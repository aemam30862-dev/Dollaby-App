import { useState, type FormEvent } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import {
  deleteCustomerAddress,
  saveCustomerAddress,
} from '../../services/authService';
import type { AppUser, CustomerAddress } from '../../types/domain';

interface CustomerAddressesProps {
  user: AppUser;
  addresses: CustomerAddress[];
  onRefresh: () => void;
}

const EMPTY_FORM = {
  label: 'المنزل',
  governorate: 'القاهرة',
  city: '',
  district: '',
  street: '',
  building: '',
  floor: '',
  apartment: '',
  landmark: '',
  phone: '',
  instructions: '',
  isDefault: false,
};

export function CustomerAddresses({ user, addresses, onRefresh }: CustomerAddressesProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM, phone: user.phone });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await saveCustomerAddress(user.uid, form);
      setForm({ ...EMPTY_FORM, phone: user.phone });
      setShowForm(false);
      setSuccess('تم حفظ العنوان بنجاح.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ العنوان.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteCustomerAddress(id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف العنوان.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-[#0F2540]">العناوين المحفوظة</h2>
          <p className="text-xs text-slate-500">أضف عناوين الاستلام والتوصيل لاستخدامها السريع في الطلبات.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white hover:bg-[#163254] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? 'إخفاء النموذج' : 'إضافة عنوان جديد'}</span>
        </button>
      </div>

      {error && <BannerNotice tone="error" message={error} />}
      {success && <BannerNotice tone="success" message={success} />}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {[
            { key: 'label', label: 'اسم العنوان', req: true },
            { key: 'governorate', label: 'المحافظة', req: true },
            { key: 'city', label: 'المدينة', req: true },
            { key: 'district', label: 'الحي / المنطقة', req: true },
            { key: 'street', label: 'الشارع', req: true },
            { key: 'building', label: 'المبنى / العمارة', req: true },
            { key: 'floor', label: 'الدور', req: true },
            { key: 'apartment', label: 'الشقة', req: true },
            { key: 'landmark', label: 'علامة مميزة', req: false },
            { key: 'phone', label: 'رقم هاتف الاستلام', req: true },
          ].map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {field.label}
              </label>
              <input
                type="text"
                required={field.req}
                value={String(form[field.key as keyof typeof form] ?? '')}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, [field.key]: e.target.value }))
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm focus:border-[#0D9488] focus:outline-none"
              />
            </div>
          ))}

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              إرشادات إضافية للمندوب
            </label>
            <input
              type="text"
              value={form.instructions}
              onChange={(e) => setForm((prev) => ({ ...prev, instructions: e.target.value }))}
              className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm focus:border-[#0D9488] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
              />
              <span>تعيين كعنوان افتراضي</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-6 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>حفظ العنوان</span>
            </button>
          </div>
        </form>
      )}

      {addresses.length === 0 ? (
        <EmptyState
          title="لا توجد عناوين محفوظة بعد"
          description="أضف عنوانك الأول لتسهيل طلبات الاستلام والتوصيل."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {addresses.map((addr) => (
            <div key={addr.id} className="rounded-xl border border-slate-200 bg-white p-5 flex justify-between gap-4">
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-[#0F2540]">{addr.label}</h3>
                  {addr.isDefault && (
                    <span className="text-[11px] text-[#0D9488] font-medium">· افتراضي</span>
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {addr.governorate} · {addr.city} · {addr.district} — {addr.street}، مبنى{' '}
                  {addr.building}، دور {addr.floor}، شقة {addr.apartment}
                </p>
                {addr.landmark && (
                  <p className="text-xs text-slate-500">علامة مميزة: {addr.landmark}</p>
                )}
                <p className="font-mono text-xs text-slate-500" dir="ltr">
                  {addr.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(addr.id)}
                aria-label="حذف العنوان"
                className="h-9 w-9 shrink-0 flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
