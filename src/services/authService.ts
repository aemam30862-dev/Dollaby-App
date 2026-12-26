import {
  authFetch,
  logOut,
  setManualSessionActive,
  signInWithGoogle,
} from '../lib/firebase';
import {
  apiUrl,
  isNativeApp,
  loadNativeSessionToken,
  setNativeSessionToken,
} from '../lib/apiConfig';
import type { AppUser, CustomerAddress, UserRole } from '../types/domain';

export interface CustomerProfilePayload {
  fullName: string;
  phone: string;
  whatsappPhone: string;
  city: string;
  district: string;
  street: string;
  building: string;
  floor: string;
  apartment: string;
}

export interface ManualRegisterPayload extends CustomerProfilePayload {
  email: string;
  password: string;
}

async function parseJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallback);
  }
  return data;
}

export async function signInWithGoogleAndSync(): Promise<{
  user: AppUser;
  bootstrapAvailable: boolean;
}> {
  setManualSessionActive(false);
  await signInWithGoogle();
  return await syncCurrentAuthUser();
}

export async function restoreManualSession(): Promise<{
  user: AppUser;
  bootstrapAvailable: boolean;
} | null> {
  try {
    const native = isNativeApp();
    const headers: Record<string, string> = { 'X-Requested-With': 'dolaby-web' };
    if (native) {
      headers['X-Dolaby-Client'] = 'capacitor';
      const savedToken = await loadNativeSessionToken();
      if (!savedToken) {
        setManualSessionActive(false);
        return null;
      }
      headers['Authorization'] = `Bearer ${savedToken}`;
    }
    const res = await fetch(apiUrl('/api/auth/session'), {
      method: 'GET',
      credentials: native ? 'omit' : 'same-origin',
      headers,
    });
    if (!res.ok) {
      setManualSessionActive(false);
      if (native) await setNativeSessionToken(null);
      return null;
    }
    const data = (await res.json()) as { user: AppUser; bootstrapAvailable: boolean };
    setManualSessionActive(true);
    return data;
  } catch {
    setManualSessionActive(false);
    return null;
  }
}

export async function registerManualAccount(payload: ManualRegisterPayload): Promise<{
  user: AppUser;
  bootstrapAvailable: boolean;
}> {
  const native = isNativeApp();
  const res = await fetch(apiUrl('/api/auth/register'), {
    method: 'POST',
    credentials: native ? 'omit' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'dolaby-web',
      ...(native ? { 'X-Dolaby-Client': 'capacitor' } : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{
    user: AppUser;
    bootstrapAvailable: boolean;
    sessionToken?: string;
  }>(res, 'تعذر إنشاء الحساب حالياً.');
  if (native && data.sessionToken) {
    await setNativeSessionToken(data.sessionToken);
  }
  setManualSessionActive(true);
  return { user: data.user, bootstrapAvailable: data.bootstrapAvailable };
}

export async function loginManualAccount(
  identifier: string,
  password: string
): Promise<{ user: AppUser; bootstrapAvailable: boolean }> {
  const native = isNativeApp();
  const res = await fetch(apiUrl('/api/auth/login'), {
    method: 'POST',
    credentials: native ? 'omit' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'dolaby-web',
      ...(native ? { 'X-Dolaby-Client': 'capacitor' } : {}),
    },
    body: JSON.stringify({ identifier, password }),
  });
  const data = await parseJsonOrThrow<{
    user: AppUser;
    bootstrapAvailable: boolean;
    sessionToken?: string;
  }>(res, 'تعذر تسجيل الدخول حالياً.');
  if (native && data.sessionToken) {
    await setNativeSessionToken(data.sessionToken);
  }
  setManualSessionActive(true);
  return { user: data.user, bootstrapAvailable: data.bootstrapAvailable };
}

export async function completeCustomerProfile(
  payload: CustomerProfilePayload
): Promise<{ user: AppUser }> {
  const res = await authFetch('/api/auth/complete-profile', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return await parseJsonOrThrow<{ user: AppUser }>(res, 'تعذر حفظ بيانات العميل.');
}

export async function syncCurrentAuthUser(extra?: {
  fullName?: string;
  phone?: string;
}): Promise<{ user: AppUser; bootstrapAvailable: boolean }> {
  const res = await authFetch('/api/auth/sync', {
    method: 'POST',
    body: JSON.stringify(extra ?? {}),
  });
  return await parseJsonOrThrow<{ user: AppUser; bootstrapAvailable: boolean }>(
    res,
    'تعذر مزامنة الحساب حالياً.'
  );
}

export async function claimInitialSuperAdmin(): Promise<{
  user: AppUser;
  bootstrapAvailable: boolean;
}> {
  const res = await authFetch('/api/auth/bootstrap-admin', {
    method: 'POST',
  });
  return await parseJsonOrThrow<{ user: AppUser; bootstrapAvailable: boolean }>(
    res,
    'تعذر تفعيل صلاحية المدير العام.'
  );
}

export async function logoutUser(): Promise<void> {
  try {
    const native = isNativeApp();
    const headers: Record<string, string> = { 'X-Requested-With': 'dolaby-web' };
    if (native) {
      headers['X-Dolaby-Client'] = 'capacitor';
      const savedToken = await loadNativeSessionToken();
      if (savedToken) headers['Authorization'] = `Bearer ${savedToken}`;
    }
    await fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: native ? 'omit' : 'same-origin',
      headers,
    });
  } catch {
    // Ignore network errors while clearing local session state
  } finally {
    setManualSessionActive(false);
    if (isNativeApp()) {
      await setNativeSessionToken(null);
    }
  }
  try {
    await logOut();
  } catch {
    // User may have signed in manually without an active Firebase session
  }
}

export async function saveCustomerAddress(
  _customerId: string,
  payload: Omit<CustomerAddress, 'id' | 'customerId' | 'createdAt'>,
  existingId?: string
): Promise<string> {
  const res = await authFetch('/api/addresses', {
    method: 'POST',
    body: JSON.stringify({ ...payload, existingId }),
  });
  const data = await parseJsonOrThrow<{ id: string }>(res, 'تعذر حفظ العنوان.');
  return data.id;
}

export async function deleteCustomerAddress(addressId: string): Promise<void> {
  const res = await authFetch(`/api/addresses/${encodeURIComponent(addressId)}`, {
    method: 'DELETE',
  });
  await parseJsonOrThrow<{ ok: boolean }>(res, 'تعذر حذف العنوان.');
}

export async function createStaffAccountByAdmin(params: {
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  department?: string;
  jobTitle?: string;
}): Promise<AppUser> {
  const res = await authFetch('/api/staff', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await parseJsonOrThrow<{ user: AppUser }>(res, 'تعذر إضافة الموظف.');
  return data.user;
}

export async function requestPasswordReset(
  identifier: string
): Promise<{ ok: boolean; message: string }> {
  const native = isNativeApp();
  const res = await fetch(apiUrl('/api/auth/forgot-password'), {
    method: 'POST',
    credentials: native ? 'omit' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'dolaby-web',
      ...(native ? { 'X-Dolaby-Client': 'capacitor' } : {}),
    },
    body: JSON.stringify({ identifier }),
  });
  return await parseJsonOrThrow<{ ok: boolean; message: string }>(
    res,
    'تعذر إرسال طلب استعادة كلمة المرور.'
  );
}

export async function fetchOwnPasswordStatus(): Promise<{ hasPassword: boolean }> {
  const res = await authFetch('/api/auth/password-status', {
    method: 'GET',
  });
  return await parseJsonOrThrow<{ hasPassword: boolean }>(
    res,
    'تعذر التحقق من حالة كلمة المرور.'
  );
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; created?: boolean }> {
  const res = await authFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return await parseJsonOrThrow<{ ok: boolean; created?: boolean }>(
    res,
    'تعذر حفظ كلمة المرور.'
  );
}

export async function resetUserPasswordByAdmin(uid: string): Promise<{
  temporaryPassword: string;
  userEmail: string;
  userPhone: string;
  userName: string;
}> {
  const res = await authFetch(`/api/admin/users/${encodeURIComponent(uid)}/reset-password`, {
    method: 'POST',
  });
  return await parseJsonOrThrow<{
    temporaryPassword: string;
    userEmail: string;
    userPhone: string;
    userName: string;
  }>(res, 'تعذر إعادة تعيين كلمة المرور.');
}
