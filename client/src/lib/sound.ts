export type NotificationTone = 'chime' | 'ping' | 'pulse' | 'off';

export const NOTIFICATION_TONES: Array<{ value: NotificationTone; label: string }> = [
  { value: 'chime', label: 'Soft Chime' },
  { value: 'ping', label: 'Crisp Ping' },
  { value: 'pulse', label: 'Gentle Pulse' },
  { value: 'off', label: 'Silent (Off)' },
];

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) sharedCtx = new AudioCtx();
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

function playNote(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.14,
  type: OscillatorType = 'sine'
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

/**
 * Play a subtle, zero-dependency notification tone using Web Audio API.
 */
export function playNotificationTone(tone: NotificationTone): void {
  if (tone === 'off') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (tone === 'chime') {
      // Warm ascending two-note chime (C6 -> G6)
      playNote(ctx, 1046.5, 0, 0.22, 0.12, 'sine');
      playNote(ctx, 1567.98, 0.11, 0.34, 0.1, 'sine');
    } else if (tone === 'ping') {
      // Single crisp glass ping (E6)
      playNote(ctx, 1318.5, 0, 0.28, 0.12, 'triangle');
    } else if (tone === 'pulse') {
      // Soft double-tap pulse
      playNote(ctx, 880, 0, 0.12, 0.11, 'sine');
      playNote(ctx, 880, 0.15, 0.16, 0.11, 'sine');
    }
  } catch {
    // Ignore autoplay restrictions before first user gesture
  }
}
