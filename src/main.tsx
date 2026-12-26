import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import {isNativeApp} from './lib/apiConfig';
import App from './App.tsx';
import './index.css';

if (import.meta.env.PROD && !isNativeApp() && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) {
      reloaded = true;
      window.location.reload();
    }
  });
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      void registration.update();
      window.setInterval(() => {
        void registration.update();
      }, 60 * 1000);
    },
  });
} else if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const reg of regs) {
      void reg.unregister();
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
