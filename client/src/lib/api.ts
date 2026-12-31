let csrfTokenMemory: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfTokenMemory = token;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (csrfTokenMemory && init.method && init.method !== 'GET' && init.method !== 'HEAD') {
    headers.set('X-CSRF-Token', csrfTokenMemory);
  }

  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  const json = await res.json().catch(() => null);

  if (!res.ok || !json || !json.ok) {
    const err = json && !json.ok ? json.error : { code: 'REQUEST_FAILED', message: `Request failed (${res.status})` };
    throw new ApiError(err.code, err.message, res.status);
  }
  return json.data as T;
}
