// Klingeltöne für WebRTC-Anrufe.
// Eingehend: eigene Audiodatei (public/sounds), ausgehend: eigene Audiodatei (public/sounds).
// Auflege-Ton: kurzer Ton per Web Audio.
// Alle Töne laufen über einen gemeinsamen AudioContext, der beim ersten Tippen/Klicken
// freigeschaltet wird. So sind die Töne auch bei eingehenden Anrufen auf Mobilgeräten hörbar.

const INCOMING_TONE_URL = '/sounds/staryak-klingelton-eingehend.mp3';
const OUTGOING_TONE_URL = '/sounds/staryak-freiton-ausgehend.mp3';

type AudioContextCtor = typeof AudioContext;

let sharedContext: AudioContext | null = null;
let unlocked = false;
const bufferCache = new Map<string, Promise<AudioBuffer | null>>();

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

/**
 * Schaltet die Tonausgabe beim ersten Nutzerkontakt frei.
 * Muss aus einem Tippen/Klicken/Tastendruck aufgerufen werden.
 */
export function unlockCallAudio(): void {
  if (unlocked) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  resumeContext(ctx);
  try {
    // Sehr kurzer stiller Ton, damit iOS/Safari die Ausgabe freigibt.
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    unlocked = true;
  } catch {
    // Beim nächsten Kontakt erneut versuchen.
  }
}

function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(url);
  if (cached) return cached;
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);
  const promise = fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error('load_failed');
      return response.arrayBuffer();
    })
    .then((data) => ctx.decodeAudioData(data))
    .catch(() => {
      bufferCache.delete(url);
      return null;
    });
  bufferCache.set(url, promise);
  return promise;
}

function startLoop(url: string): () => void {
  const ctx = getAudioContext();
  if (!ctx) return () => undefined;
  resumeContext(ctx);

  let stopped = false;
  let source: AudioBufferSourceNode | null = null;

  const start = (buffer: AudioBuffer) => {
    if (stopped || !ctx) return;
    try {
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      source = null;
    }
  };

  void loadBuffer(url).then((buffer) => {
    if (stopped) return;
    if (buffer) {
      start(buffer);
      return;
    }
    // Fallback über ein Audio-Element, falls das Dekodieren fehlschlägt.
    if (typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(url);
      audio.loop = true;
      void audio.play().catch(() => undefined);
      stopFallback = () => {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // ignorieren
        }
        audio.src = '';
      };
    } catch {
      // ignorieren
    }
  });

  let stopFallback: (() => void) | null = null;

  // Falls die Ausgabe noch gesperrt ist, bei der nächsten Berührung erneut starten.
  const onGesture = () => unlockCallAudio();
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('keydown', onGesture);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
    if (source) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignorieren
      }
      source = null;
    }
    stopFallback?.();
    stopFallback = null;
  };

  return stop;
}

/** Klingelton bei eingehendem Anruf (Datei, Endlosschleife bis zum Stopp). */
export function startIncomingRingtone(): () => void {
  return startLoop(INCOMING_TONE_URL);
}

/** Freizeichenton für ausgehende Anrufe (Datei, Endlosschleife bis zum Stopp). */
export function startOutgoingRingtone(): () => void {
  return startLoop(OUTGOING_TONE_URL);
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
  resumeContext(ctx);
  const t = ctx.currentTime + 0.02;
  playTone(ctx, t, 0.18, 620, 0.18);
  playTone(ctx, t + 0.2, 0.26, 392, 0.18);
}
