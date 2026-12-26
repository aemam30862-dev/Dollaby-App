import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Flashlight, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (decodedText: string) => void;
}

export function QrScannerModal({ open, onClose, onScan }: QrScannerModalProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    setError(null);
    setTorchSupported(false);
    setTorchOn(false);

    const elementId = 'dolaby-qr-reader';
    const scanner = new Html5Qrcode(elementId);
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          const cleaned = decodedText.replace(/^DOLABY:/i, '').trim();
          onScan(cleaned);
          void scanner.stop().catch(() => undefined);
          onClose();
        },
        () => {
          // Ignore individual frame decode misses
        }
      )
      .then(() => {
        if (!mounted) return;
        try {
          const caps = scanner.getRunningTrackCapabilities() as { torch?: boolean };
          setTorchSupported(Boolean(caps?.torch));
        } catch {
          setTorchSupported(false);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setError(
          'تعذر تشغيل الكاميرا. يرجى السماح بصلاحية الكاميرا في المتصفح أو إدخال كود الفلاير يدوياً.'
        );
      });

    return () => {
      mounted = false;
      if (scanner.isScanning) {
        void scanner.stop().catch(() => undefined);
      }
      scannerRef.current = null;
    };
  }, [open, onScan, onClose]);

  const handleToggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    try {
      const next = !torchOn;
      await scanner.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setError('الفلاش غير مدعوم على هذا الجهاز.');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2 text-[#0F2540]">
            <Camera className="h-5 w-5 text-[#0D9488]" />
            <h3 className="text-base font-semibold">مسح رمز QR للفلاير</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الماسح"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl bg-slate-900">
          <div id="dolaby-qr-reader" className="w-full min-h-[260px]" />
        </div>

        {error && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">وجّه الكاميرا نحو رمز QR على الفلاير</span>
          {torchSupported && (
            <button
              type="button"
              onClick={handleToggleTorch}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                torchOn
                  ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Flashlight className="h-4 w-4" />
              <span>{torchOn ? 'إطفاء الفلاش' : 'تشغيل الفلاش'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
