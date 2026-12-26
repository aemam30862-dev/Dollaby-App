import { useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Loader2, Plus, X } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { ALL_ROLES, ROLE_LABELS, ROLE_PERMISSIONS } from '../../lib/rbac';
import {
  createStaffAccountByAdmin,
  resetUserPasswordByAdmin,
} from '../../services/authService';
import { updateStaffUserRecord } from '../../services/catalogService';
import type { AppUser, UserRole } from '../../types/domain';

interface StaffAndRbacProps {
  user: AppUser;
  allUsers: AppUser[];
  onRefresh: () => void;
}

export function StaffAndRbac({ user, allUsers, onRefresh }: StaffAndRbacProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('delivery_rep');
  const [department, setDepartment] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{
    userName: string;
    userEmail: string;
    userPhone: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  const handleCreateStaff = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      await createStaffAccountByAdmin({
        fullName,
        email,
        phone,
        role,
        department,
      });
      setFullName('');
      setEmail('');
      setPhone('');
      setDepartment('');
      setSuccess('تم تسجيل الموظف بنجاح. فور دخوله بحساب Google بنفس البريد الإلكتروني سيتم تفعيل صلاحياته تلقائياً.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء حساب الموظف.');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async (
    target: AppUser,
    nextRole: UserRole,
    status: 'active' | 'suspended'
  ) => {
    setBusyId(target.uid);
    setError(null);
    setSuccess(null);
    try {
      await updateStaffUserRecord({
        uid: target.uid,
        role: nextRole,
        status,
        department: target.department,
        jobTitle: target.jobTitle,
        actor: user,
      });
      setSuccess(`تم تحديث صلاحيات ${target.fullName}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث المستخدم.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (target: AppUser) => {
    setBusyId(target.uid);
    setError(null);
    setSuccess(null);
    try {
      const result = await resetUserPasswordByAdmin(target.uid);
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
    <div className="space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Create Staff Directly */}
      <form
        onSubmit={handleCreateStaff}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h2 className="text-base font-bold text-[#0F2540]">إضافة موظف أو مندوب توصيل</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="الاسم بالكامل"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3"
          />
          <input
            type="email"
            required
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="staff@dolaby.local"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-right font-mono"
          />
          <input
            type="tel"
            required
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01012345678"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-right font-mono"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3"
          >
            {ALL_ROLES.filter((r) => r !== 'customer').map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="القسم (اختياري)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2540] px-5 text-xs font-semibold text-white cursor-pointer"
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          <span>إضافة / ترقية الموظف</span>
        </button>
        <p className="text-[11px] text-slate-500">
          سيحصل الموظف على دوره الوظيفي تلقائياً فور دخوله بحساب Google المرتبط بنفس البريد، أو يمكنك
          إصدار كلمة مرور مؤقتة له من الجدول أدناه بعد تفعيل حسابه.
        </p>
      </form>

      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2540]">كلمة مرور مؤقتة جديدة</h3>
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
                اسم الدخول:{' '}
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
              تظهر كلمة المرور هذه مرة واحدة فقط وتم إغلاق جميع الجلسات القديمة لهذا المستخدم. أرسلها له
              ووجّهه لتغييرها من زر «تغيير كلمة المرور».
            </p>
            <button
              type="button"
              onClick={() => setResetResult(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#0F2540] text-xs font-bold text-white cursor-pointer"
            >
              تم النسخ وإغلاق
            </button>
          </div>
        </div>
      )}

      {allUsers.length === 0 ? (
        <EmptyState title="لا يوجد مستخدمون مسجلون بعد" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">الاسم</th>
                <th className="px-4 py-3 font-semibold">البريد / الهاتف</th>
                <th className="px-4 py-3 font-semibold">الدور الوظيفي</th>
                <th className="px-4 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">كلمة المرور</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {allUsers.map((u) => (
                <tr key={u.uid}>
                  <td className="px-4 py-3 font-semibold text-[#0F2540]">{u.fullName}</td>
                  <td className="px-4 py-3">
                    <p className="font-mono text-slate-600" dir="ltr">
                      {u.email}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400" dir="ltr">
                      {u.phone}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      disabled={busyId === u.uid || u.uid === user.uid}
                      value={u.role}
                      onChange={(e) =>
                        void handleUpdate(u, e.target.value as UserRole, u.status)
                      }
                      className="min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      disabled={busyId === u.uid || u.uid === user.uid}
                      value={u.status}
                      onChange={(e) =>
                        void handleUpdate(u, u.role, e.target.value as 'active' | 'suspended')
                      }
                      className="min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="active">نشط</option>
                      <option value="suspended">موقوف</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    {u.uid === user.uid ? (
                      <span className="text-[11px] text-slate-400">حسابك</span>
                    ) : u.uid.startsWith('pending_') ? (
                      <span className="text-[11px] text-amber-700">بانتظار الدخول</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === u.uid}
                        onClick={() => void handleResetPassword(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F2540] hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>إصدار كلمة مرور</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Role Permission Matrix Overview */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-base font-bold text-[#0F2540]">مصفوفة الأدوار والصلاحيات (11 دور)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {ALL_ROLES.map((r) => (
            <div key={r} className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3">
              <p className="font-bold text-[#0F2540]">{ROLE_LABELS[r]}</p>
              <p className="font-mono text-[11px] text-slate-500 mt-0.5">{r}</p>
              <p className="mt-2 text-slate-600 tabular-nums">
                عدد الصلاحيات الممنوحة: {ROLE_PERMISSIONS[r].length}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
