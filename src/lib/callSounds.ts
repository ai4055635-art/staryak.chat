// Eingebaute Klingeltöne für WebRTC-Anrufe (Web Audio API, keine Audiodateien nötig).

let sharedContext: AudioContext | null = null;

type AudioContextCtor = typeof AudioContext;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor: AudioContextCtor | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === 'closed') {
    try {
      sharedContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedContext;
}

function resumeContext(ctx: AudioContext) {
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

function playTone(
  ctx: AudioContext,
  startAt: number,
  duration: number,
  frequency: number,
  volume: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, startAt);
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.02);
  gain.gain.setValueAtTime(volume, startAt + Math.max(0.03, duration - 0.06));
  gain.gain.linearRampToValueAtTime(0, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

/**
 * Startet das Klingeln für einen eingehenden Anruf.
 * Gibt eine Funktion zurück, die das Klingeln wieder stoppt.
 */
export function startIncomingRingtone(): () => void {
  const ctx = getAudioContext();
  if (!ctx) return () => undefined;
  resumeContext(ctx);

  let stopped = false;
  const timers: number[] = [];

  const ringOnce = () => {
    if (stopped) return;
    const ctxNow = getAudioContext();
    if (!ctxNow) return;
    resumeContext(ctxNow);
    const t = ctxNow.currentTime + 0.03;
    // Zwei kurze Doppeltöne, dann Pause (klassisches Klingeln).
    playTone(ctxNow, t, 0.32, 880, 0.18);
    playTone(ctxNow, t + 0.4, 0.32, 880, 0.18);
    playTone(ctxNow, t + 0.9, 0.32, 660, 0.16);
  };

  ringOnce();
  const interval = window.setInterval(ringOnce, 2400);
  timers.push(interval);

  return () => {
    if (stopped) return;
    stopped = true;
    timers.forEach((id) => window.clearInterval(id));
  };
}

/** Kurzer Ton beim Auflegen oder Beenden eines Anrufs. */
export function playCallEndTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  resumeContext(ctx);
  const t = ctx.currentTime + 0.02;
  playTone(ctx, t, 0.18, 620, 0.18);
  playTone(ctx, t + 0.2, 0.26, 392, 0.18);
}
