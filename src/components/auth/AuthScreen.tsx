import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, MapPin, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import { DolabyLogo } from '../ui/DolabyLogo';
import { BannerNotice } from '../ui/EmptyState';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { isNativeApp } from '../../lib/apiConfig';
import {
  loginManualAccount,
  registerManualAccount,
  requestPasswordReset,
  signInWithGoogleAndSync,
} from '../../services/authService';
import type { AppUser } from '../../types/domain';

interface AuthScreenProps {
  onAuthenticated: (user: AppUser, bootstrapAvailable: boolean) => void;
}

type AuthTab = 'login' | 'register';

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingSubmit, setLoadingSubmit] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');

  // Manual login state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Manual registration state (Email + Password + 9 required fields)
  const [email, setEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [street, setStreet] = useState('');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [apartment, setApartment] = useState('');

  const busy = loadingGoogle || loadingSubmit;

  const handleTabSwitch = (nextTab: AuthTab) => {
    setError(null);
    setInfoNotice(null);
    setForgotMode(false);
    setTab(nextTab);
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    const idVal = forgotIdentifier.trim();
    if (!idVal || idVal.length < 4) {
      setError('يرجى إدخال البريد الإلكتروني أو رقم التلفون المسجل.');
      return;
    }
    setLoadingSubmit(true);
    try {
      const res = await requestPasswordReset(idVal);
      setInfoNotice(res.message);
      setForgotIdentifier('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الاستعادة.');
    } finally {
      setLoadingSubmit(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoadingGoogle(true);
    try {
      const { user, bootstrapAvailable } = await signInWithGoogleAndSync();
      onAuthenticated(user, bootstrapAvailable);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول حالياً.';
      if (msg.includes('popup-closed-by-user')) {
        setError('تم إغلاق نافذة تسجيل الدخول قبل الإكمال.');
      } else {
        setError(msg);
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleManualLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !loginPassword) {
      setError('يرجى إدخال البريد الإلكتروني أو رقم التلفون وكلمة المرور.');
      return;
    }
    setLoadingSubmit(true);
    try {
      const { user, bootstrapAvailable } = await loginManualAccount(
        identifier.trim(),
        loginPassword
      );
      onAuthenticated(user, bootstrapAvailable);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول حالياً.');
    } finally {
      setLoadingSubmit(false);
    }
  };

  const handleManualRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const effectiveWhatsapp = (sameAsPhone ? phone : whatsappPhone).trim();
    if (!email.trim().includes('@')) {
      setError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    if (registerPassword.length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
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
    if (
      !city.trim() ||
      !district.trim() ||
      !street.trim() ||
      !building.trim() ||
      !floor.trim() ||
      !apartment.trim()
    ) {
      setError('يرجى إدخال جميع بيانات العنوان (المدينة، المنطقة، الشارع، العمارة، الدور، رقم الشقة).');
      return;
    }

    setLoadingSubmit(true);
    try {
      const { user, bootstrapAvailable } = await registerManualAccount({
        email: email.trim().toLowerCase(),
        password: registerPassword,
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
      onAuthenticated(user, bootstrapAvailable);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب حالياً.');
    } finally {
      setLoadingSubmit(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6F9]">
      {/* Brand Column */}
      <div className="lg:col-span-5 bg-[#0F2540] text-white p-8 sm:p-12 flex flex-col justify-between">
        <div>
          <DolabyLogo inverted />
          <h1 className="mt-10 text-3xl sm:text-4xl font-bold leading-snug [text-wrap:balance]">
            إدارة احترافية لخدمة كي الملابس من الباب للباب
          </h1>
          <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-300 max-w-md">
            منصة دولابي المركزية للعملاء، مناديب الاستلام والتوصيل، مركز التشغيل والفحص،
            إدارة الفلايرز ورموز QR، المحفظة المحاسبية، والتقارير التشغيلية — متزامنة لحظياً بين جميع الأجهزة.
          </p>
        </div>

        <div className="mt-12 space-y-5 border-t border-white/10 pt-8 text-sm">
          <div className="flex items-start gap-3">
            <Truck className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">استلام وتسليم موثق برمز OTP</p>
              <p className="text-xs text-slate-300 mt-0.5">
                حجز محمي للفلاير عند الطلب وتأكيد التسليم النهائي برمز تحقق مخصص لكل عميل.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">فحص فعلي واعتماد سعر شفاف</p>
              <p className="text-xs text-slate-300 mt-0.5">
                يعتمد السعر النهائي فقط بعد الفحص الفعلي داخل مركز التشغيل بواسطة الموظف المخوّل.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">بيانات موحدة وآمنة لجميع المستخدمين</p>
              <p className="text-xs text-slate-300 mt-0.5">
                الطلبات والفلايرز والمحفظة وسجل التدقيق متاحة لحظياً للعميل والمندوب والإدارة من أي جهاز.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Form Column */}
      <div className="lg:col-span-7 flex flex-col items-center justify-center p-5 sm:p-8 gap-4">
        <div
          className={`w-full rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-xs transition-all ${
            tab === 'register' ? 'max-w-xl' : 'max-w-md'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-[#0F2540]">مرحباً بك في دولابي</h2>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
            يمكنك تسجيل الدخول بالبريد الإلكتروني أو رقم التلفون وكلمة المرور، أو المتابعة مباشرة بحساب Google.
          </p>

          {/* Tabs */}
          <div className="mt-5 grid grid-cols-2 rounded-xl bg-[#F4F6F9] p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => handleTabSwitch('login')}
              className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                tab === 'login'
                  ? 'bg-white text-[#0F2540] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F2540]'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('register')}
              className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                tab === 'register'
                  ? 'bg-white text-[#0F2540] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F2540]'
              }`}
            >
              إنشاء حساب عميل
            </button>
          </div>

          <div className="mt-5 space-y-4">
            {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
            {infoNotice && (
              <BannerNotice tone="success" message={infoNotice} onDismiss={() => setInfoNotice(null)} />
            )}

            {tab === 'login' ? (
              forgotMode ? (
                <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    أدخل بريدك الإلكتروني أو رقم تلفونك المسجل وسيتواصل معك مسؤول دولابي فوراً بعد
                    التحقق لإصدار كلمة مرور مؤقتة جديدة.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                      البريد الإلكتروني أو رقم التلفون
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      required
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      placeholder="name@example.com أو 010xxxxxxxx"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-4 text-sm font-bold text-white hover:bg-[#0F766E] disabled:opacity-60 cursor-pointer"
                    >
                      {loadingSubmit && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>إرسال طلب إعادة التعيين</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode(false);
                        setError(null);
                      }}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      العودة لتسجيل الدخول
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={(e) => void handleManualLogin(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1.5">
                      البريد الإلكتروني أو رقم التلفون
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="name@example.com أو 010xxxxxxxx"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#0F2540]">
                        كلمة المرور
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(true);
                          setForgotIdentifier(identifier);
                          setError(null);
                          setInfoNotice(null);
                        }}
                        className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                      >
                        نسيت كلمة المرور؟
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 pe-11 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute inset-y-0 end-0 px-3 flex items-center text-slate-500 hover:text-[#0F2540] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2540] px-4 text-sm font-bold text-white hover:bg-[#163254] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loadingSubmit && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{loadingSubmit ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول'}</span>
                  </button>
                </form>
              )
            ) : (
              <form onSubmit={(e) => void handleManualRegister(e)} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                      البريد الإلكتروني <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="email"
                      dir="ltr"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                      كلمة المرور <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={registerPassword}
                        onChange={(e) => setRegisterPassword(e.target.value)}
                        placeholder="6 أحرف على الأقل"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 pe-10 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute inset-y-0 end-0 px-3 flex items-center text-slate-500 hover:text-[#0F2540] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3.5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                      الاسم بالكامل <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="مثال: أحمد محمد علي"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        رقم التلفون <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        required
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          if (sameAsPhone) setWhatsappPhone(e.target.value);
                        }}
                        placeholder="010xxxxxxxx"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] text-start focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1 gap-2">
                        <label className="text-xs font-semibold text-[#0F2540]">
                          رقم واتساب <span className="text-rose-500">*</span>
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0D9488] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={sameAsPhone}
                            onChange={(e) => {
                              setSameAsPhone(e.target.checked);
                              if (e.target.checked) setWhatsappPhone(phone);
                            }}
                            className="rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                          />
                          <span>نفس التلفون</span>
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
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] text-start disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3.5 space-y-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2540]">
                    <MapPin className="h-4 w-4 text-[#0D9488]" />
                    <span>بيانات العنوان الكامل</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        المدينة <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="مثال: القاهرة"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        المنطقة <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                        placeholder="مثال: مدينة نصر"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                      الشارع <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder="مثال: شارع عباس العقاد"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        العمارة <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={building}
                        onChange={(e) => setBuilding(e.target.value)}
                        placeholder="رقم العمارة"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        الدور <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={floor}
                        onChange={(e) => setFloor(e.target.value)}
                        placeholder="رقم الدور"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2540] mb-1">
                        رقم الشقة <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={apartment}
                        onChange={(e) => setApartment(e.target.value)}
                        placeholder="رقم الشقة"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-[#0F2540] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-4 text-sm font-bold text-white hover:bg-[#0b7f75] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingSubmit && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{loadingSubmit ? 'جاري إنشاء الحساب...' : 'إنشاء الحساب'}</span>
                </button>
              </form>
            )}

            {!isNativeApp() && (
              <>
                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center" aria-hidden="true">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-3 text-slate-500">أو</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-[#0F2540] shadow-xs hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingGoogle ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#0D9488]" />
                  ) : (
                    <GoogleIcon />
                  )}
                  <span>
                    {loadingGoogle ? 'جاري تسجيل الدخول...' : 'المتابعة بحساب Google'}
                  </span>
                </button>
              </>
            )}
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 flex items-center justify-between text-xs text-slate-500">
            <span>مصر · EGP</span>
            <span>دولابي | DOLABY</span>
          </div>
        </div>

        {!isNativeApp() && (
          <div className={`w-full ${tab === 'register' ? 'max-w-xl' : 'max-w-md'}`}>
            <PWAInstallButton variant="card" showFallback />
          </div>
        )}
      </div>
    </div>
  );
}
