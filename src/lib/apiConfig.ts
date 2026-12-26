import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const DEFAULT_NATIVE_API_BASE = 'https://dolaby-1.ai.studio';
const NATIVE_TOKEN_KEY = 'dolaby_native_session_token';

let nativeTokenInMemory: string | null = null;

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): 'android' | 'ios' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

export function getApiBaseUrl(): string {
  if (!isNativeApp()) return '';
  const raw = String(import.meta.env.VITE_API_BASE_URL || DEFAULT_NATIVE_API_BASE).trim();
  return raw.replace(/\/+$/, '');
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalized}` : normalized;
}

export function getNativeSessionTokenSync(): string | null {
  if (!isNativeApp()) return null;
  return nativeTokenInMemory;
}

export async function loadNativeSessionToken(): Promise<string | null> {
  if (!isNativeApp()) return null;
  if (nativeTokenInMemory) return nativeTokenInMemory;
  try {
    const { value } = await Preferences.get({ key: NATIVE_TOKEN_KEY });
    nativeTokenInMemory = value && value.startsWith('dlb_') ? value : null;
    return nativeTokenInMemory;
  } catch {
    return null;
  }
}

export async function setNativeSessionToken(token: string | null): Promise<void> {
  if (!isNativeApp()) return;
  nativeTokenInMemory = token && token.startsWith('dlb_') ? token : null;
  try {
    if (nativeTokenInMemory) {
      await Preferences.set({ key: NATIVE_TOKEN_KEY, value: nativeTokenInMemory });
    } else {
      await Preferences.remove({ key: NATIVE_TOKEN_KEY });
    }
  } catch {
    // Ignore native storage errors gracefully
  }
}
