import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeImageProps {
  value: string;
  size?: number;
  alt?: string;
}

export const QrCodeImage: React.FC<QrCodeImageProps> = ({
  value,
  size = 260,
  alt = 'QR-Code für die StarYak-Anmeldung',
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    QRCode.toDataURL(value, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: size,
      color: { dark: '#0b0817', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div
      className="flex items-center justify-center rounded-3xl bg-white p-3 shadow-[0_18px_50px_rgba(106,90,249,0.35)]"
      style={{ width: size + 24, height: size + 24 }}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={alt}
          width={size}
          height={size}
          className="block rounded-xl"
        />
      ) : (
        <div className="grid h-full w-full place-items-center rounded-xl bg-slate-100 px-3 text-center text-xs font-medium text-slate-600">
          {failed ? 'QR-Code konnte nicht erstellt werden.' : 'QR-Code wird erstellt…'}
        </div>
      )}
    </div>
  );
};
