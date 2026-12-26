import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { apiUrl, getNativeSessionTokenSync, isNativeApp } from './apiConfig';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

let manualSessionActive = false;

export function setManualSessionActive(active: boolean): void {
  manualSessionActive = active;
}

export function isManualSessionActive(): boolean {
  return manualSessionActive;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const native = isNativeApp();
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'dolaby-web');
  if (native) {
    headers.set('X-Dolaby-Client', 'capacitor');
  }
  if (manualSessionActive && native) {
    const nativeToken = getNativeSessionTokenSync();
    if (nativeToken) {
      headers.set('Authorization', `Bearer ${nativeToken}`);
    }
  } else if (!manualSessionActive) {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(apiUrl(input), {
    ...init,
    headers,
    credentials: native ? 'omit' : 'same-origin',
  });
}
