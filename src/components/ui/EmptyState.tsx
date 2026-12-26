import type { ReactNode } from 'react';
import { Inbox, Loader2 } from 'lucide-react';

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <Inbox className="h-9 w-9 text-slate-400" strokeWidth={1.5} />
      <h3 className="mt-3 text-sm font-semibold text-[#0F2540]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingPanel({ label = 'جاري تحميل البيانات...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-slate-500">
      <Loader2 className="h-6 w-6 animate-spin text-[#0D9488]" />
      <span className="mt-3 text-xs font-medium">{label}</span>
    </div>
  );
}

export function BannerNotice({
  tone,
  message,
  onDismiss,
}: {
  tone: 'error' | 'success' | 'warning' | 'info';
  message: string;
  onDismiss?: () => void;
}) {
  const styles =
    tone === 'error'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : tone === 'success'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : tone === 'warning'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-sky-50 text-sky-800 border-sky-200';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs sm:text-sm leading-relaxed ${styles}`}
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-current opacity-70 hover:opacity-100 font-medium whitespace-nowrap cursor-pointer"
        >
          إغلاق
        </button>
      )}
    </div>
  );
}
