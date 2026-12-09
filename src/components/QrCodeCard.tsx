import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

interface QrCodeCardProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeCard({ value, size = 168, className = '' }: QrCodeCardProps) {
  const [qrSrc, setQrSrc] = useState<string>('');

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(value, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrSrc(url);
      })
      .catch(() => {
        if (active) setQrSrc('');
      });

    return () => {
      active = false;
    };
  }, [size, value]);

  if (!qrSrc) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-xl bg-slate-100 animate-pulse ${className}`}
      />
    );
  }

  return (
    <img
      src={qrSrc}
      alt="رمز QR للاتصال المباشر"
      width={size}
      height={size}
      className={`rounded-xl bg-white p-1.5 border border-slate-200 block ${className}`}
    />
  );
}
