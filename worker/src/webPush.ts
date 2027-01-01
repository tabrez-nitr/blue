/**
 * Zero-dependency Web Push (RFC 8292 VAPID ES256 + RFC 8291 aes128gcm)
 * built purely with standard Web Crypto API for Cloudflare Workers.
 */

function b64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlDecode(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.byteLength;
  }
  return out;
}

async function createVapidJwt(
  audience: string,
  subject: string,
  vapidPublicKeyB64Url: string,
  vapidPrivateKeyB64Url: string
): Promise<string> {
  const pubRaw = b64UrlDecode(vapidPublicKeyB64Url); // 65 bytes: 0x04 || x(32) || y(32)
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('Invalid VAPID public key');
  }
  const x = b64UrlEncode(pubRaw.slice(1, 33));
  const y = b64UrlEncode(pubRaw.slice(33, 65));

  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x,
    y,
    d: vapidPrivateKeyB64Url,
    ext: true,
  };

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const enc = new TextEncoder();
  const header = b64UrlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = b64UrlEncode(enc.encode(JSON.stringify({ aud: audience, exp, sub: subject })));
  const unsigned = `${header}.${payload}`;

  // Web Crypto ECDSA P-256 returns raw IEEE P1363 (r || s, 64 bytes), which JWT ES256 requires
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    enc.encode(unsigned)
  );
  const sig = b64UrlEncode(new Uint8Array(sigBuf));
  return `${unsigned}.${sig}`;
}

async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

/**
 * Encrypt a UTF-8 push payload per RFC 8291 (aes128gcm content-encoding).
 */
async function encryptWebPushPayload(
  payloadText: string,
  uaPublicKeyB64Url: string,
  authSecretB64Url: string
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const uaPublicRaw = b64UrlDecode(uaPublicKeyB64Url);
  const authSecret = b64UrlDecode(authSecretB64Url);

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicRaw,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeys = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair;

  const asPublicRaw = new Uint8Array(
    (await crypto.subtle.exportKey('raw', asKeys.publicKey)) as ArrayBuffer
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0],
      asKeys.privateKey,
      256
    )
  );

  // RFC 8291 Section 3.3 key derivation
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublicRaw, asPublicRaw);
  const ikm = await hkdfSha256(sharedSecret, authSecret, keyInfo, 32);

  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);

  const cek = await hkdfSha256(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfSha256(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12);

  // Plaintext + 0x02 final record delimiter
  const paddedPlaintext = concatBytes(enc.encode(payloadText), new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlaintext)
  );

  // RFC 8188 header: salt(16) || rs(4, BE=4096) || idlen(1=65) || keyid(65)
  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rsBytes, new Uint8Array([asPublicRaw.byteLength]), asPublicRaw);

  return concatBytes(header, ciphertext);
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
}

export async function sendWebPush(
  sub: PushSubscriptionRecord,
  payload: { title: string; body: string; url?: string; tag?: string },
  vapid: { publicKey: string; privateKey: string; subject: string }
): Promise<{ ok: boolean; status: number; expired: boolean }> {
  const endpointUrl = new URL(sub.endpoint);
  const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
  const jwt = await createVapidJwt(audience, vapid.subject, vapid.publicKey, vapid.privateKey);
  const encryptedBody = await encryptWebPushPayload(
    JSON.stringify(payload),
    sub.p256dh_key,
    sub.auth_key
  );

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      TTL: '86400',
      Urgency: 'high',
    },
    body: encryptedBody,
  });

  return {
    ok: res.ok,
    status: res.status,
    expired: res.status === 404 || res.status === 410,
  };
}
