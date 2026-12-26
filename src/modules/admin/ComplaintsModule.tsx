import { useEffect, useState, type FormEvent } from 'react';
import { ImagePlus, Loader2, Send } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { TicketStatusBadge } from '../../components/ui/StatusBadge';
import { formatDateTime } from '../../lib/format';
import {
  hasPermission,
  ROLE_LABELS,
  TICKET_CATEGORY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
} from '../../lib/rbac';
import {
  addComplaintMessage,
  createComplaintTicket,
  fetchComplaintMessages,
  updateComplaintTicket,
  uploadComplaintAttachment,
} from '../../services/catalogService';
import type {
  AppUser,
  ComplaintMessage,
  ComplaintTicket,
  OrderRecord,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../types/domain';

interface ComplaintsModuleProps {
  user: AppUser;
  tickets: ComplaintTicket[];
  orders: OrderRecord[];
  onRefresh: () => void;
}

export function ComplaintsModule({
  user,
  tickets,
  orders,
  onRefresh,
}: ComplaintsModuleProps) {
  const canManage = hasPermission(user.role, 'complaints:manage', user.customPermissions);

  const [category, setCategory] = useState<TicketCategory>('ironing_quality');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [orderId, setOrderId] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState<ComplaintTicket | null>(null);
  const [messages, setMessages] = useState<ComplaintMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedTicket) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    void fetchComplaintMessages(selectedTicket.id, canManage).then((list) => {
      if (!cancelled) setMessages(list);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTicket, canManage]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const linkedOrder = orders.find((o) => o.id === orderId);
      await createComplaintTicket({
        actor: user,
        category,
        subject,
        description,
        orderId: linkedOrder?.id ?? null,
        orderNumber: linkedOrder?.orderNumber ?? null,
        attachments,
      });
      setSubject('');
      setDescription('');
      setOrderId('');
      setAttachments([]);
      setSuccess('تم تسجيل التذكرة بنجاح وسيتم متابعتها من خدمة العملاء.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الشكوى.');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await addComplaintMessage({
        ticketId: selectedTicket.id,
        body: replyText,
        isInternal: canManage ? isInternal : false,
        actor: user,
      });
      setReplyText('');
      const refreshed = await fetchComplaintMessages(selectedTicket.id, canManage);
      setMessages(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرد.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (ticket: ComplaintTicket, status: TicketStatus) => {
    setBusy(true);
    try {
      await updateComplaintTicket(
        ticket.id,
        {
          status,
          resolvedAt: status === 'resolved' ? new Date().toISOString() : ticket.resolvedAt ?? null,
        },
        user
      );
      setSelectedTicket({ ...ticket, status });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث التذكرة.');
    } finally {
      setBusy(false);
    }
  };

  const handlePriorityChange = async (ticket: ComplaintTicket, priority: TicketPriority) => {
    setBusy(true);
    try {
      await updateComplaintTicket(ticket.id, { priority }, user);
      setSelectedTicket({ ...ticket, priority });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Submit Ticket Form */}
      <form onSubmit={handleCreate} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-bold text-[#0F2540]">تقديم شكوى أو طلب دعم</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as TicketCategory)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            {(Object.keys(TICKET_CATEGORY_LABELS) as TicketCategory[]).map((k) => (
              <option key={k} value={k}>
                {TICKET_CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>

          <select
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">ربط بطلب (اختياري)...</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNumber}
              </option>
            ))}
          </select>

          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="عنوان الشكوى"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
        </div>
        <textarea
          rows={3}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="اشرح تفاصيل المشكلة..."
          className="w-full rounded-lg border border-slate-300 p-3 text-xs"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] cursor-pointer">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            <span>إرفاق صورة ({attachments.length})</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setUploading(true);
                try {
                  const url = await uploadComplaintAttachment(file);
                  setAttachments((prev) => [...prev, url]);
                } catch {
                  setError('تعذر رفع المرفق.');
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] rounded-lg bg-[#0F2540] px-5 text-xs font-semibold text-white cursor-pointer"
          >
            إرسال التذكرة
          </button>
        </div>
      </form>

      {/* Tickets Grid & Thread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-3">
          {tickets.length === 0 ? (
            <EmptyState title="لا توجد تذاكر حالياً" />
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTicket(t)}
                className={`w-full rounded-xl border bg-white p-4 text-start transition-colors cursor-pointer ${
                  selectedTicket?.id === t.id ? 'border-[#0D9488]' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#0F2540]">
                    {t.ticketNumber}
                  </span>
                  <TicketStatusBadge status={t.status} />
                </div>
                <p className="mt-1.5 text-sm font-semibold text-[#0F2540]">{t.subject}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {TICKET_CATEGORY_LABELS[t.category]} · {TICKET_PRIORITY_LABELS[t.priority]}
                  {t.orderNumber ? ` · ${t.orderNumber}` : ''}
                </p>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-7">
          {!selectedTicket ? (
            <EmptyState title="اختر تذكرة لعرض المحادثة والتفاصيل" />
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0F2540]">{selectedTicket.subject}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedTicket.customerName} · {formatDateTime(selectedTicket.createdAt)}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <select
                      value={selectedTicket.status}
                      onChange={(e) =>
                        void handleStatusChange(selectedTicket, e.target.value as TicketStatus)
                      }
                      className="min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      {(Object.keys(TICKET_STATUS_LABELS) as TicketStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {TICKET_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    <select
                      value={selectedTicket.priority}
                      onChange={(e) =>
                        void handlePriorityChange(selectedTicket, e.target.value as TicketPriority)
                      }
                      className="min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      {(Object.keys(TICKET_PRIORITY_LABELS) as TicketPriority[]).map((p) => (
                        <option key={p} value={p}>
                          {TICKET_PRIORITY_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <p className="text-sm leading-relaxed text-slate-700 bg-[#F4F6F9] rounded-lg p-3">
                {selectedTicket.description}
              </p>

              <div className="space-y-2 max-h-[260px] overflow-y-auto">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-3 text-xs ${
                      m.isInternal
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span className="font-semibold text-[#0F2540]">
                        {m.senderName} ({ROLE_LABELS[m.senderRole]})
                        {m.isInternal ? ' · ملاحظة داخلية' : ''}
                      </span>
                      <span className="font-mono">{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="text-slate-700">{m.body}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleReply} className="space-y-2 pt-2 border-t border-slate-200">
                <textarea
                  rows={2}
                  required
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="اكتب ردك..."
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  {canManage ? (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isInternal}
                        onChange={(e) => setIsInternal(e.target.checked)}
                      />
                      <span>ملاحظة داخلية (لا تظهر للعميل)</span>
                    </label>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>إرسال</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
