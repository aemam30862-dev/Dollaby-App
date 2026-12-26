import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCanvasProps {
  value: string;
  size?: number;
  label?: string;
  showDownload?: boolean;
}

export function QrCanvas({ value, size = 144, label, showDownload = false }: QrCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: Math.max(size * 2, 256),
      margin: 1,
      color: { dark: '#0F2540', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${(label || value).replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    link.click();
  };

  return (
    <div className="inline-flex flex-col items-center gap-2">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label || value}
          style={{ width: size, height: size }}
          className="rounded border border-slate-200 bg-white p-1"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded border border-slate-200 bg-slate-50 text-[10px] text-slate-400"
        >
          QR
        </div>
      )}
      {showDownload && dataUrl && (
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] hover:text-[#0F766E] cursor-pointer no-print"
        >
          <Download className="h-3.5 w-3.5" />
          <span>تنزيل PNG</span>
        </button>
      )}
    </div>
  );
}
