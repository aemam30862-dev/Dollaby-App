import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { isNativeApp } from '../../lib/apiConfig';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card' | 'sidebar';
  showFallback?: boolean;
}

export function PWAInstallButton({
  variant = 'compact',
  showFallback = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isNativeApp()) {
    return null;
  }

  const canRender = isInstallable || isIOS || showFallback;
  if (!canRender) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">تثبيت التطبيق</span>
          <span className="sm:hidden">تثبيت</span>
        </button>
      )}

      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors cursor-pointer"
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>تثبيت التطبيق على الهاتف</span>
        </button>
      )}

      {variant === 'card' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full flex items-center justify-between gap-3 rounded-xl border border-[#0D9488]/30 bg-teal-50/70 px-4 py-3 text-start hover:bg-teal-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0D9488] text-white">
              <Smartphone className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F2540]">تثبيت دولابي على الموبايل</p>
              <p className="text-xs text-slate-600 truncate">
                {isInstallable
                  ? 'اضغط هنا لتنزيل التطبيق مباشرة على الشاشة الرئيسية'
                  : isIOS
                  ? 'اضغط لعرض خطوات التثبيت على آيفون / آيباد'
                  : 'استخدمه كتطبيق سريع ومباشر من الشاشة الرئيسية'}
              </p>
            </div>
          </div>
          <Download className="h-5 w-5 shrink-0 text-[#0D9488]" />
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200 text-[#0F2540]">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="دولابي"
                  className="h-10 w-10 rounded-xl border border-slate-200"
                />
                <div>
                  <h3 id="pwa-guide-title" className="text-base font-bold">
                    تثبيت تطبيق دولابي
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isIOS ? 'لأجهزة iPhone / iPad' : 'خطوات التثبيت من المتصفح'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    1
                  </span>
                  <span>
                    تأكد إنك فاتح التطبيق من متصفح <strong>Safari</strong>، واضغط على زر{' '}
                    <strong className="inline-flex items-center gap-1">
                      المشاركة <Share className="h-3.5 w-3.5 inline text-[#0D9488]" />
                    </strong>{' '}
                    في الشريط بالأسفل.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    2
                  </span>
                  <span>
                    مرّر للأسفل واضغط على <strong>إضافة إلى الشاشة الرئيسية</strong> (Add to Home Screen).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    3
                  </span>
                  <span>
                    اضغط <strong>إضافة (Add)</strong> وهتظهر أيقونة <strong>دولابي</strong> على شاشة موبايلك مباشرة.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    1
                  </span>
                  <span>
                    اضغط على أيقونة{' '}
                    <strong className="inline-flex items-center gap-0.5">
                      القائمة <MoreVertical className="h-3.5 w-3.5 inline text-[#0D9488]" />
                    </strong>{' '}
                    في أعلى متصفح Chrome أو Edge.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    2
                  </span>
                  <span>
                    اختر <strong>تثبيت التطبيق</strong> أو <strong>الإضافة إلى الشاشة الرئيسية</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F2540] text-white text-xs font-bold">
                    3
                  </span>
                  <span>
                    أكد التثبيت وهيتفتح <strong>دولابي</strong> بملء الشاشة زي أي تطبيق موبايل.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[42px] rounded-lg bg-[#0F2540] text-sm font-semibold text-white hover:bg-[#163254] transition-colors cursor-pointer"
            >
              فهمت، إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
}
