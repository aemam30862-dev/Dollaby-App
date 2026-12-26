import { useState, type FormEvent } from 'react';
import { Loader2, LogOut, MapPin, ShieldCheck, UserCheck } from 'lucide-react';
import { DolabyLogo } from '../ui/DolabyLogo';
import { BannerNotice } from '../ui/EmptyState';
import { completeCustomerProfile } from '../../services/authService';
import type { AppUser } from '../../types/domain';

interface CompleteProfileScreenProps {
  user: AppUser;
  bootstrapAvailable: boolean;
  bootstrapping: boolean;
  onClaimSuperAdmin: () => void;
  onCompleted: (updatedUser: AppUser) => void;
  onLogout: () => void;
}

export function CompleteProfileScreen({
  user,
  bootstrapAvailable,
  bootstrapping,
  onClaimSuperAdmin,
  onCompleted,
  onLogout,
}: CompleteProfileScreenProps) {
  const [fullName, setFullName] = useState(user.fullName || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [sameAsPhone, setSameAsPhone] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState(user.whatsappPhone || '');
  const [city, setCity] = useState(user.city || '');
  const [district, setDistrict] = useState(user.district || '');
  const [street, setStreet] = useState(user.street || '');
  const [building, setBuilding] = useState(user.building || '');
  const [floor, setFloor] = useState(user.floor || '');
  const [apartment, setApartment] = useState(user.apartment || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleToggleSameAsPhone = (checked: boolean) => {
    setSameAsPhone(checked);
    if (checked) {
      setWhatsappPhone(phone);
    }
  };

  const handlePhoneChange = (value: string) => {
    setPhone(value);
    if (sameAsPhone) {
      setWhatsappPhone(value);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const effectiveWhatsapp = (sameAsPhone ? phone : whatsappPhone).trim();
    if (fullName.trim().length < 2) {
      setError('يرجى إدخال الاسم بالكامل.');
      return;
    }
    if (phone.trim().length < 8) {
      setError('يرجى إدخال رقم تلفون صحيح.');
      return;
    }
    if (effectiveWhatsapp.length < 8) {
      setError('يرجى إدخال رقم واتساب صحيح.');
      return;
    }
    if (!city.trim() || !district.trim() || !street.trim() || !building.trim() || !floor.trim() || !apartment.trim()) {
      setError('يرجى إكمال جميع بيانات العنوان (المدينة، المنطقة، الشارع، العمارة، الدور، رقم الشقة).');
      return;
    }

    setSubmitting(true);
    try {
      const { user: updated } = await completeCustomerProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        whatsappPhone: effectiveWhatsapp,
        city: city.trim(),
        district: district.trim(),
        street: street.trim(),
        building: building.trim(),
        floor: floor.trim(),
        apartment: apartment.trim(),
      });
      onCompleted(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ البيانات حالياً.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] py-8 px-4 sm:px-6 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl space-y-4">
        <div className="flex items-center justify-between">
          <DolabyLogo />
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>

        {bootstrapAvailable && user.role !== 'super_admin' && (
          <div className="rounded-xl border border-[#0D9488]/40 bg-teal-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-[#0F2540]">
                <p className="font-bold">إعداد المدير العام (مرة واحدة فقط)</p>
                <p className="text-slate-600 mt-0.5">
                  لا يوجد مدير عام مسجل بعد. إذا كان هذا حساب المالك، اضغط لتفعيله كمدير عام مباشرة.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={bootstrapping}
              onClick={onClaimSuperAdmin}
              className="min-h-[40px] rounded-lg bg-[#0F2540] px-4 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer"
            >
              {bootstrapping ? 'جاري التفعيل...' : 'تفعيل كمدير عام'}
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
            <div className="h-10 w-10 rounded-xl bg-teal-50 text-[#0D9488] flex items-center justify-center shrink-0">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#0F2540]">استكمال بيانات العميل</h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-600">
                أهلاً بك! قبل استخدام حسابك لأول مرة، يرجى إدخال بيانات التواصل والعنوان الكامل
                وسيتم حفظه تلقائياً كعنوانك الرئيسي للطلبات.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
            {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                  الاسم بالكامل <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثال: أحمد محمد علي"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    رقم التلفون <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    value={phone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="text-xs font-semibold text-[#0F2540]">
                      رقم واتساب <span className="text-rose-500">*</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0D9488] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sameAsPhone}
                        onChange={(e) => handleToggleSameAsPhone(e.target.checked)}
                        className="rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                      />
                      <span>نفس رقم التلفون</span>
                    </label>
                  </div>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    disabled={sameAsPhone}
                    value={sameAsPhone ? phone : whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] text-start disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2540]">
                <MapPin className="h-4 w-4 text-[#0D9488]" />
                <span>عنوان الاستلام والتوصيل الرئيسي</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    المدينة <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="مثال: القاهرة"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    المنطقة <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="مثال: مدينة نصر"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                  الشارع <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="مثال: شارع عباس العقاد"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    العمارة <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={building}
                    onChange={(e) => setBuilding(e.target.value)}
                    placeholder="رقم العمارة"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    الدور <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={floor}
                    onChange={(e) => setFloor(e.target.value)}
                    placeholder="رقم الدور"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                    رقم الشقة <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={apartment}
                    onChange={(e) => setApartment(e.target.value)}
                    placeholder="رقم الشقة"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-4 py-3 text-sm font-bold text-white hover:bg-[#0b7f75] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{submitting ? 'جاري حفظ البيانات...' : 'حفظ البيانات والمتابعة إلى دولابي'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
