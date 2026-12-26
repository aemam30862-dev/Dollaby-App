import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.dolaby.mobile',
  appName: 'دولابي',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0F2540',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0F2540',
    },
    SplashScreen: {
      backgroundColor: '#0F2540',
      launchShowDuration: 1500,
      showSpinner: false,
      androidSplashResourceName: 'splash',
    },
  },
};

export default config;
