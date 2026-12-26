import { useMemo, useState } from 'react';
import { Check, Copy, KeyRound, Search, X } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatDate, formatTokens } from '../../lib/format';
import { resetUserPasswordByAdmin } from '../../services/authService';
import type { AppUser, OrderRecord, WalletAccount } from '../../types/domain';

interface CustomersDirectoryProps {
  customers: AppUser[];
  orders: OrderRecord[];
  wallets: WalletAccount[];
  currency: string;
  canResetPassword?: boolean;
}

export function CustomersDirectory({
  customers,
  orders,
  wallets,
  canResetPassword = false,
}: CustomersDirectoryProps) {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{
    userName: string;
    userEmail: string;
    userPhone: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        (c.whatsappPhone ?? '').includes(q) ||
        (c.city ?? '').toLowerCase().includes(q) ||
        (c.district ?? '').toLowerCase().includes(q) ||
        (c.street ?? '').toLowerCase().includes(q)
    );
  }, [customers, search]);

  const handleResetPassword = async (c: AppUser) => {
    setBusyId(c.uid);
    setError(null);
    try {
      const result = await resetUserPasswordByAdmin(c.uid);
      setCopiedTemp(false);
      setResetResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyTemp = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTemp(true);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  return (
    <div className="space-y-4">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث بالاسم، البريد، التلفون، واتساب، المدينة أو المنطقة..."
          className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white ps-9 pe-3 text-xs"
        />
      </div>

      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2540]">كلمة مرور مؤقتة للعميل</h3>
                <p className="text-xs text-slate-500 mt-0.5">{resetResult.userName}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="text-slate-400 hover:text-[#0F2540] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 space-y-2 text-xs">
              <p className="text-slate-600">
                رقم الدخول:{' '}
                <span className="font-mono font-semibold text-[#0F2540]" dir="ltr">
                  {resetResult.userPhone || resetResult.userEmail}
                </span>
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-300 bg-white px-3 py-2">
                <span className="font-mono text-base font-bold tracking-wider text-[#0F2540]" dir="ltr">
                  {resetResult.temporaryPassword}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyTemp(resetResult.temporaryPassword)}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0D9488] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {copiedTemp ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedTemp ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>
            </div>
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              تظهر مرة واحدة فقط وتم إغلاق الجلسات القديمة للعميل. أرسلها له عبر واتساب أو الهاتف
              وانصحه بتغييرها بعد الدخول.
            </p>
            <button
              type="button"
              onClick={() => setResetResult(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#0F2540] text-xs font-bold text-white cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="لا يوجد عملاء مطابقون" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">العميل</th>
                <th className="px-4 py-3 font-semibold">التلفون / واتساب</th>
                <th className="px-4 py-3 font-semibold">العنوان الكامل</th>
                <th className="px-4 py-3 font-semibold">الطلبات</th>
                <th className="px-4 py-3 font-semibold">رصيد المحفظة</th>
                <th className="px-4 py-3 font-semibold">تاريخ التسجيل</th>
                {canResetPassword && <th className="px-4 py-3 font-semibold">الأمان</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => {
                const count = orders.filter((o) => o.customerId === c.uid).length;
                const wallet = wallets.find((w) => w.customerId === c.uid);
                const hasAddress = c.city || c.district || c.street || c.building || c.floor || c.apartment;
                const areaLine = [c.city, c.district].filter(Boolean).join(' - ');
                const detailParts = [
                  c.street ? `شارع ${c.street}` : '',
                  c.building ? `عمارة ${c.building}` : '',
                  c.floor ? `دور ${c.floor}` : '',
                  c.apartment ? `شقة ${c.apartment}` : '',
                ].filter(Boolean);
                return (
                  <tr key={c.uid}>
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-[#0F2540]">{c.fullName}</p>
                      <p className="font-mono text-[11px] text-slate-500" dir="ltr">
                        {c.email}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top space-y-1">
                      <p className="font-mono text-slate-700" dir="ltr">
                        {c.phone || '—'}
                      </p>
                      {c.whatsappPhone && (
                        <p className="font-mono text-[11px] text-[#0D9488]" dir="ltr">
                          WA: {c.whatsappPhone}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-slate-600 max-w-xs">
                      {hasAddress ? (
                        <div className="space-y-0.5">
                          {areaLine && <p className="font-medium text-[#0F2540]">{areaLine}</p>}
                          {detailParts.length > 0 && (
                            <p className="text-[11px] text-slate-500">{detailParts.join(' · ')}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">غير مكتمل</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top font-mono">{count}</td>
                    <td className="px-4 py-3 align-top font-mono text-[#0D9488]">
                      {formatTokens(wallet?.balance ?? 0)}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-slate-500">
                      {formatDate(c.createdAt)}
                    </td>
                    {canResetPassword && (
                      <td className="px-4 py-3 align-top">
                        <button
                          type="button"
                          disabled={busyId === c.uid}
                          onClick={() => void handleResetPassword(c)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F2540] hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>كلمة مرور مؤقتة</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
