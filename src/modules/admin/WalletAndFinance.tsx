import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Loader2,
  Smartphone,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { downloadCsv, formatCurrency, formatDateTime, formatTokens } from '../../lib/format';
import { hasPermission, WALLET_TX_LABELS } from '../../lib/rbac';
import {
  recordWalletLedgerEntry,
  reviewManualTransferTopup,
} from '../../services/walletService';
import type {
  AppUser,
  PaymentGatewayStatus,
  PaymentTopup,
  WalletAccount,
  WalletTransaction,
  WalletTransactionType,
} from '../../types/domain';

interface WalletAndFinanceProps {
  user: AppUser;
  wallets: WalletAccount[];
  transactions: WalletTransaction[];
  paymentTopups: PaymentTopup[];
  paymentGateway: PaymentGatewayStatus;
  currency: string;
  onRefresh: () => void;
}

const METHOD_LABELS: Record<string, string> = {
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستا باي',
  card: 'بطاقة بنكية',
  wallet: 'محفظة إلكترونية',
};

export function WalletAndFinance({
  user,
  wallets,
  transactions,
  paymentTopups,
  paymentGateway,
  currency,
  onRefresh,
}: WalletAndFinanceProps) {
  const canAdjust = hasPermission(user.role, 'wallet:adjust', user.customPermissions);
  const [customerId, setCustomerId] = useState('');
  const [txType, setTxType] = useState<WalletTransactionType>('credit');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<PaymentTopup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const pendingTransfers = paymentTopups.filter((p) => p.status === 'pending');

  const handleReview = async (topup: PaymentTopup, decision: 'approve' | 'reject') => {
    setReviewingId(topup.id);
    setError(null);
    setSuccess(null);
    try {
      await reviewManualTransferTopup(
        topup.id,
        decision,
        decision === 'reject' ? rejectNote.trim() : undefined
      );
      setRejectingId(null);
      setRejectNote('');
      setSuccess(
        decision === 'approve'
          ? `تم اعتماد تحويل ${topup.customerName} (${formatCurrency(topup.amountEgp, topup.currency)}) وإضافة التوكنز إلى محفظته.`
          : `تم رفض طلب شحن ${topup.customerName}.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ المراجعة.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const target = wallets.find((w) => w.customerId === customerId);
    if (!target) {
      setError('يرجى اختيار حساب عميل.');
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await recordWalletLedgerEntry({
        customerId: target.customerId,
        customerName: target.customerName,
        customerEmail: target.customerEmail,
        type: txType,
        amount: Number(amount),
        description: description || WALLET_TX_LABELS[txType],
        reason,
        referenceKey: `manual-${user.uid.slice(0, 5)}-${Date.now()}`,
        actor: user,
      });
      setAmount('');
      setDescription('');
      setReason('');
      setSuccess('تم تسجيل القيد المحاسبي وتحديث الرصيد ذرياً.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل القيد.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `dolaby-wallet-ledger-${Date.now()}.csv`,
      ['العميل', 'نوع العملية', 'المبلغ', 'الرصيد قبل', 'الرصيد بعد', 'السبب', 'المسؤول', 'التاريخ'],
      transactions.map((t) => [
        t.customerName,
        WALLET_TX_LABELS[t.type],
        t.amount,
        t.balanceBefore,
        t.balanceAfter,
        t.reason,
        t.createdByName,
        formatDateTime(t.createdAt),
      ])
    );
  };

  const channelsReady = [
    paymentGateway.vodafoneCashEnabled ? 'فودافون كاش' : '',
    paymentGateway.instapayEnabled ? 'إنستا باي' : '',
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Transfer Channels Readiness Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-teal-50 text-[#0D9488] flex items-center justify-center shrink-0">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#0F2540]">قنوات شحن المحفظة (فودافون كاش وإنستا باي)</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {channelsReady.length > 0
                ? `مفعلة وتستقبل طلبات العملاء حالياً: ${channelsReady.join(' · ')}.`
                : 'لم تتم إضافة رقم فودافون كاش أو حساب إنستا باي بعد. أضفهما من قسم إعدادات النظام ليظهرا للعملاء فوراً.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {pendingTransfers.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
              <Clock className="h-3.5 w-3.5" />
              {pendingTransfers.length} بانتظار المراجعة
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              channelsReady.length > 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-700'
            }`}
          >
            {channelsReady.length > 0 ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            {channelsReady.length > 0 ? 'مفعلة' : 'بانتظار الإعداد'}
          </span>
        </div>
      </div>

      {/* Pending Transfers Approval Queue */}
      {paymentTopups.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[#0F2540]">
            طلبات شحن المحفظة (فودافون كاش وإنستا باي)
          </h3>
          <div className="space-y-3">
            {paymentTopups.map((p) => {
              const isPending = p.status === 'pending';
              const isBusy = reviewingId === p.id;
              const isRejecting = rejectingId === p.id;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border bg-white p-4 space-y-3 ${
                    isPending ? 'border-amber-300' : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F2540]">
                          {p.method === 'instapay' ? (
                            <Zap className="h-3.5 w-3.5 text-indigo-600" />
                          ) : (
                            <Smartphone className="h-3.5 w-3.5 text-rose-600" />
                          )}
                          {METHOD_LABELS[p.method] ?? p.method}
                        </span>
                        <span className="text-sm font-bold text-[#0F2540]">{p.customerName}</span>
                        <span className="font-mono text-[11px] text-slate-400" dir="ltr">
                          {p.merchantOrderId}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        المحوّل منه:{' '}
                        <span className="font-mono font-semibold text-[#0F2540]" dir="ltr">
                          {p.senderIdentifier || '—'}
                        </span>
                        {p.transferReference && (
                          <>
                            {' · '}رقم العملية:{' '}
                            <span className="font-mono font-semibold text-[#0F2540]" dir="ltr">
                              {p.transferReference}
                            </span>
                          </>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono">
                        {formatDateTime(p.createdAt)}
                        {p.reviewedByName ? ` · روجع بواسطة ${p.reviewedByName}` : ''}
                      </p>
                      {p.status === 'rejected' && p.failureReason && (
                        <p className="text-xs text-rose-600">سبب الرفض: {p.failureReason}</p>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      <div className="text-end">
                        <p className="font-mono text-lg font-bold text-[#0F2540]">
                          {formatCurrency(p.amountEgp, p.currency)}
                        </p>
                        {p.tokensAmount && (
                          <p className="font-mono text-xs text-[#0D9488]">
                            {p.tokensAmount} توكن
                          </p>
                        )}
                      </div>

                      {p.status === 'paid' && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> تم الاعتماد والشحن
                        </span>
                      )}
                      {p.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                          <XCircle className="h-3.5 w-3.5" /> مرفوض
                        </span>
                      )}
                      {p.status === 'failed' && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                          <XCircle className="h-3.5 w-3.5" /> فشل
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    {p.receiptImage && (
                      <button
                        type="button"
                        onClick={() => setReceiptPreview(p)}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0F2540] hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>عرض الإيصال</span>
                      </button>
                    )}

                    {canAdjust && isPending && !isRejecting && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(p, 'approve')}
                          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0b7f75] disabled:opacity-60 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>اعتماد وإضافة التوكنز</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectingId(p.id);
                            setRejectNote('');
                          }}
                          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>رفض</span>
                        </button>
                      </>
                    )}

                    {canAdjust && isPending && isRejecting && (
                      <div className="w-full flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          placeholder="سبب الرفض (اختياري — سيظهر للعميل)"
                          className="flex-1 min-w-[200px] min-h-[36px] rounded-lg border border-rose-300 px-3 text-xs"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(p, 'reject')}
                          className="min-h-[36px] rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                        >
                          تأكيد الرفض
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectNote('');
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-600 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {canAdjust && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h2 className="text-base font-bold text-[#0F2540]">إضافة قيد محاسبي يدوي للمحفظة</h2>
          <p className="text-xs text-slate-500">
            لا يتم تعديل أي رصيد مباشرة. تُسجل كل عملية كقيد محاسبي دائم غير قابل للحذف.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              required
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">اختر العميل...</option>
              {wallets.map((w) => (
                <option key={w.customerId} value={w.customerId}>
                  {w.customerName} ({formatTokens(w.balance)})
                </option>
              ))}
            </select>

            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as WalletTransactionType)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
            >
              {(Object.keys(WALLET_TX_LABELS) as WalletTransactionType[]).map((k) => (
                <option key={k} value={k}>
                  {WALLET_TX_LABELS[k]}
                </option>
              ))}
            </select>

            <input
              type="number"
              required
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="الكمية (توكن)"
              className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
            />

            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="السبب (إلزامي)"
              className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
            />

            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white cursor-pointer"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>تنفيذ القيد</span>
            </button>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="وصف مختصر يظهر للعميل (اختياري)"
            className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
          />
        </form>
      )}

      {/* Wallet Ledger Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0F2540]">دفتر قيود المحافظ (Ledger)</h3>
          <button
            type="button"
            disabled={transactions.length === 0}
            onClick={handleExport}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#0F2540] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>

        {transactions.length === 0 ? (
          <EmptyState title="لا توجد قيود مالية مسجلة بعد" />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm text-right">
              <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">العميل</th>
                  <th className="px-4 py-3 font-semibold">النوع</th>
                  <th className="px-4 py-3 font-semibold">التوكنز</th>
                  <th className="px-4 py-3 font-semibold">قبل / بعد</th>
                  <th className="px-4 py-3 font-semibold">السبب</th>
                  <th className="px-4 py-3 font-semibold">بواسطة</th>
                  <th className="px-4 py-3 font-semibold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {transactions.map((t) => {
                  const isCredit = t.type === 'credit' || t.type === 'refund';
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 font-medium text-[#0F2540]">{t.customerName}</td>
                      <td className="px-4 py-3">{WALLET_TX_LABELS[t.type]}</td>
                      <td
                        className={`px-4 py-3 font-mono font-semibold tabular-nums ${
                          isCredit ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatTokens(t.amount)}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                        {formatTokens(t.balanceBefore)} ← {formatTokens(t.balanceAfter)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{t.reason}</td>
                      <td className="px-4 py-3 text-slate-500">{t.createdByName}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                        {formatDateTime(t.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receipt Lightbox Modal */}
      {receiptPreview && receiptPreview.receiptImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setReceiptPreview(null)}
        >
          <div
            className="relative max-w-lg w-full rounded-2xl bg-white p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-[#0F2540]">
                  إيصال تحويل — {receiptPreview.customerName}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {formatCurrency(receiptPreview.amountEgp, receiptPreview.currency)} ·{' '}
                  {receiptPreview.merchantOrderId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                aria-label="إغلاق"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={receiptPreview.receiptImage}
              alt="إيصال التحويل"
              className="w-full max-h-[70vh] object-contain rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      )}
    </div>
  );
}
