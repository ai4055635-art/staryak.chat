import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Keyboard,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';

export interface QrScanResult {
  ok: boolean;
  message: string;
}

interface QrScannerProps {
  title?: string;
  hint?: string;
  onCancel: () => void;
  onResult: (raw: string) => Promise<QrScanResult>;
}

type Phase = 'starting' | 'scanning' | 'processing' | 'success' | 'error' | 'camera-error';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
}

function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
  return typeof w.BarcodeDetector === 'function' ? w.BarcodeDetector : null;
}

function errorName(error: unknown): string {
  return (error as { name?: string } | null)?.name || '';
}

function cameraErrorMessage(error: unknown): string {
  const name = errorName(error);
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'Kamera-Zugriff wurde verweigert. Erlaube den Kamerazugriff für die StarYak-App in den Android-Einstellungen und tippe auf „Erneut scannen“, oder gib den Code manuell ein.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Keine Kamera gefunden. Du kannst den Code manuell eingeben.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Die Kamera wird gerade von einer anderen App verwendet. Schließe die andere App und tippe auf „Erneut scannen“.';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Die Kamera unterstützt die angeforderten Einstellungen nicht. Tippe auf „Erneut scannen“ oder gib den Code manuell ein.';
  }
  if (name === 'NotSupportedError') {
    return 'Kamera ist in dieser Umgebung nicht verfügbar. Erlaube den Kamerazugriff in den Android-Einstellungen für die StarYak-App oder gib den Code manuell ein.';
  }
  return 'Kamera konnte nicht gestartet werden. Erlaube den Kamerazugriff oder gib den Code manuell ein.';
}

/** Einige Android-WebViews lehnen facingMode-/Größen-Constraints ab – dann ohne Constraints erneut versuchen. */
async function requestCameraStream(): Promise<MediaStream> {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices?.getUserMedia) {
    const error = new Error('unsupported');
    error.name = 'NotSupportedError';
    throw error;
  }
  try {
    return await mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
  } catch (error) {
    const name = errorName(error);
    if (
      name === 'NotAllowedError' ||
      name === 'PermissionDeniedError' ||
      name === 'SecurityError'
    ) {
      throw error;
    }
    return mediaDevices.getUserMedia({ audio: false, video: true });
  }
}

export const QrScanner: React.FC<QrScannerProps> = ({
  title = 'QR-Code scannen',
  hint,
  onCancel,
  onResult,
}) => {
  const [phase, setPhase] = useState<Phase>('starting');
  const [message, setMessage] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [cameraRun, setCameraRun] = useState(0);

  const phaseRef = useRef<Phase>('starting');
  const busyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const frameSeenRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const handleRawRef = useRef<(raw: string) => Promise<void>>(async () => undefined);

  phaseRef.current = phase;

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (watchdogRef.current !== null) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore
      }
      video.srcObject = null;
    }
  }, []);

  const handleRaw = useCallback(
    async (raw: string) => {
      stopCamera();
      setPhase('processing');
      setMessage('QR-Code wird geprüft…');
      try {
        const result = await onResult(raw);
        setMessage(result.message);
        setPhase(result.ok ? 'success' : 'error');
        busyRef.current = result.ok;
      } catch (error) {
        setMessage(
          error instanceof Error ? error.message : 'QR-Code konnte nicht verarbeitet werden.'
        );
        setPhase('error');
        busyRef.current = false;
      }
    },
    [onResult, stopCamera]
  );

  handleRawRef.current = handleRaw;

  useEffect(() => {
    let cancelled = false;
    busyRef.current = false;
    frameSeenRef.current = false;
    detectorRef.current = null;

    const schedule = () => {
      if (cancelled || busyRef.current) return;
      timerRef.current = window.setTimeout(() => {
        void detectFrame();
      }, 240);
    };

    const decodeWithJsQr = (video: HTMLVideoElement): string | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const maxSide = 720;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(image.data, image.width, image.height, {
        inversionAttempts: 'attemptBoth',
      });
      return decoded?.data ?? null;
    };

    const detectFrame = async () => {
      if (cancelled || busyRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        schedule();
        return;
      }

      if (!frameSeenRef.current) {
        frameSeenRef.current = true;
        if (watchdogRef.current !== null) {
          window.clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        setPhase('scanning');
      }

      let raw: string | null = null;
      try {
        const DetectorCtor = getBarcodeDetectorCtor();
        if (DetectorCtor) {
          if (!detectorRef.current) {
            detectorRef.current = new DetectorCtor({ formats: ['qr_code'] });
          }
          const codes = await detectorRef.current.detect(video);
          raw = codes.find((code) => Boolean(code.rawValue))?.rawValue ?? null;
        }
      } catch {
        detectorRef.current = null;
      }

      if (!raw && !cancelled) {
        try {
          raw = decodeWithJsQr(video);
        } catch {
          raw = null;
        }
      }

      if (raw) {
        busyRef.current = true;
        stopCamera();
        void handleRawRef.current(raw);
        return;
      }
      schedule();
    };

    const run = async () => {
      setPhase('starting');
      setCameraError('');
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setCameraError(
          'Die Kamera ist nur über eine sichere HTTPS-Verbindung verfügbar. Du kannst den Code manuell eingeben.'
        );
        setShowManual(true);
        setPhase('camera-error');
        return;
      }
      try {
        const stream = await requestCameraStream();
        if (cancelled || busyRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;

        stream.getVideoTracks().forEach((track) => {
          track.addEventListener('ended', () => {
            if (cancelled || busyRef.current || streamRef.current !== stream) return;
            stopCamera();
            setCameraError(
              'Die Kamera wurde beendet, zum Beispiel durch eine andere App. Tippe auf „Erneut scannen“.'
            );
            setShowManual(true);
            setPhase('camera-error');
          });
        });

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Manche WebViews brauchen loadedmetadata, bevor play() erneut klappt.
          await new Promise<void>((resolve) => {
            const onReady = () => {
              video.removeEventListener('loadedmetadata', onReady);
              void video.play().then(
                () => resolve(),
                () => resolve()
              );
            };
            video.addEventListener('loadedmetadata', onReady);
            window.setTimeout(() => {
              video.removeEventListener('loadedmetadata', onReady);
              resolve();
            }, 2500);
          });
        }
        if (cancelled || busyRef.current) {
          stopCamera();
          return;
        }

        watchdogRef.current = window.setTimeout(() => {
          if (cancelled || frameSeenRef.current || busyRef.current) return;
          stopCamera();
          setCameraError(
            'Die Kameravorschau konnte nicht gestartet werden. Tippe auf „Erneut scannen“ oder gib den Code manuell ein.'
          );
          setShowManual(true);
          setPhase('camera-error');
        }, 10_000);

        schedule();
      } catch (error) {
        if (cancelled) return;
        stopCamera();
        setCameraError(cameraErrorMessage(error));
        setShowManual(true);
        setPhase('camera-error');
      }
    };

    void run();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [cameraRun, stopCamera]);

  // Kamera im Hintergrund freigeben und beim Zurückkehren sauber neu starten.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopCamera();
        return;
      }
      const current = phaseRef.current;
      if (current === 'starting' || current === 'scanning') {
        busyRef.current = false;
        frameSeenRef.current = false;
        setCameraRun((run) => run + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [stopCamera]);

  const retryCamera = () => {
    busyRef.current = false;
    frameSeenRef.current = false;
    setMessage('');
    setCameraError('');
    setPhase('starting');
    setCameraRun((run) => run + 1);
  };

  const handleManualSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const value = manualValue.trim();
    if (!value) return;
    busyRef.current = true;
    setShowManual(false);
    void handleRaw(value);
  };

  return (
    <div
      className="sy-safe-x fixed inset-0 z-50 flex flex-col bg-night/95 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="sy-safe-top flex items-center justify-between gap-3 px-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-snow">{title}</h2>
          {hint ? <p className="mt-0.5 text-xs leading-relaxed text-mist">{hint}</p> : null}
        </div>
        <button type="button" onClick={onCancel} className="sse-icon-btn" aria-label="Scanner schließen">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="sy-mobile-scroll px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-md flex-col gap-4">
          <div className="relative aspect-square w-full overflow-hidden rounded-[1.75rem] border border-line-strong bg-black shadow-[0_0_60px_rgba(106,90,249,0.25)]">
            <video
              ref={videoRef}
              className={`h-full w-full object-cover ${
                phase === 'scanning' || phase === 'starting' ? 'opacity-100' : 'opacity-25'
              }`}
              playsInline
              muted
              autoPlay
            />
            <canvas ref={canvasRef} className="hidden" />

            {phase === 'scanning' ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-3/5 w-3/5 rounded-3xl border-2 border-brand-soft/80 shadow-[0_0_0_9999px_rgba(6,4,13,0.45)]">
                  <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-2xl border-l-4 border-t-4 border-brand" />
                  <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-2xl border-r-4 border-t-4 border-brand" />
                  <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-brand" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-brand" />
                </div>
              </div>
            ) : null}

            {phase === 'starting' || phase === 'processing' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night/65 px-6 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-brand-soft" />
                <p className="text-sm font-semibold text-snow">
                  {phase === 'starting' ? 'Kamera wird gestartet…' : message}
                </p>
              </div>
            ) : null}

            {phase === 'camera-error' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night/90 px-6 text-center">
                <Camera className="h-8 w-8 text-warn" />
                <p className="text-sm leading-relaxed text-snow">{cameraError}</p>
              </div>
            ) : null}

            {phase === 'success' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night/90 px-6 text-center">
                <CheckCircle2 className="h-12 w-12 text-success" />
                <p className="text-sm font-semibold text-snow">{message}</p>
              </div>
            ) : null}

            {phase === 'error' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night/90 px-6 text-center">
                <AlertCircle className="h-10 w-10 text-danger" />
                <p className="text-sm font-semibold text-snow">{message}</p>
              </div>
            ) : null}
          </div>

          {phase === 'scanning' ? (
            <p className="text-center text-xs leading-relaxed text-mist">
              Richte die Kamera auf den QR-Code. Er wird automatisch erkannt.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {phase === 'error' || phase === 'camera-error' ? (
              <button type="button" onClick={retryCamera} className="sse-btn-primary sy-tap flex-1">
                <RefreshCw className="h-4 w-4" />
                Erneut scannen
              </button>
            ) : null}
            {phase === 'success' ? (
              <button type="button" onClick={onCancel} className="sse-btn-primary sy-tap flex-1">
                Fertig
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowManual((value) => !value)}
              className="sse-btn-secondary sy-tap flex-1"
            >
              <Keyboard className="h-4 w-4" />
              Code manuell eingeben
            </button>
          </div>

          {showManual ? (
            <form onSubmit={handleManualSubmit} className="sse-card flex flex-col gap-3 p-4">
              <label className="sse-input-label" htmlFor="qr-manual-input">
                QR-Code-Inhalt oder Token
              </label>
              <textarea
                id="qr-manual-input"
                value={manualValue}
                onChange={(event) => setManualValue(event.target.value)}
                rows={2}
                dir="auto"
                maxLength={2000}
                className="sse-input sy-text-safe resize-none text-sm"
                placeholder="QR-Code-Inhalt hier einfügen"
                autoFocus
              />
              <button
                type="submit"
                disabled={!manualValue.trim()}
                className="sse-btn-primary sy-tap"
              >
                Code prüfen
              </button>
            </form>
          ) : null}

          {phase === 'starting' || phase === 'scanning' || phase === 'processing' ? (
            <button type="button" onClick={onCancel} className="sse-btn-ghost sy-tap w-full">
              Abbrechen
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};
