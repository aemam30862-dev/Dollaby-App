import { authFetch } from './firebase';

// Audit logs and notifications are generated authoritatively by the server API.
export async function markNotificationRead(id: string): Promise<void> {
  const res = await authFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'تعذر تحديث الإشعار.');
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await authFetch('/api/notifications/read-all', {
    method: 'POST',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'تعذر تحديث الإشعارات.');
  }
}
