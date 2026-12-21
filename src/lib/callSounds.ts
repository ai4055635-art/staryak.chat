// Klingeltöne für WebRTC-Anrufe.
// Eingehend: eigene Audiodatei (public/sounds), ausgehend: eigene Audiodatei (public/sounds).
// Auflege-Ton: kurzer Ton per Web Audio.

const INCOMING_TONE_URL = '/sounds/staryak-klingelton-eingehend.mp3';
const OUTGOING_TONE_URL = '/sounds/staryak-freiton-ausgehend.mp3';

function startLoop(url: string): () => void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return () => undefined;
  let audio: HTMLAudioElement;
  try {
    audio = new Audio(url);
  } catch {
    return () => undefined;
  }
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = 1;

  const tryPlay = () => {
    void audio.play().catch(() => undefined);
  };
  // Falls der Browser Autoplay blockiert, beim ersten Tippen/Klick erneut starten.
  const onGesture = () => {
    if (audio.paused) tryPlay();
  };

  tryPlay();
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('keydown', onGesture);

  return () => {
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignorieren
    }
    audio.src = '';
  };
}

/** Klingelton bei eingehendem Anruf (Datei, Endlosschleife bis zum Stopp). */
export function startIncomingRingtone(): () => void {
  return startLoop(INCOMING_TONE_URL);
}

/** Freizeichenton für ausgehende Anrufe (Datei, Endlosschleife bis zum Stopp). */
export function startOutgoingRingtone(): () => void {
  return startLoop(OUTGOING_TONE_URL);
}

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

/** Kurzer Ton beim Auflegen oder Beenden eines Anrufs. */
export function playCallEndTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  const t = ctx.currentTime + 0.02;
  playTone(ctx, t, 0.18, 620, 0.18);
  playTone(ctx, t + 0.2, 0.26, 392, 0.18);
}
