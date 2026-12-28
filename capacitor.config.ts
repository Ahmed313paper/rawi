import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mirva.rawi',
  appName: 'راوي',
  webDir: 'dist',
  backgroundColor: '#7BC9C9',
  android: {
    allowMixedContent: false,
    backgroundColor: '#7BC9C9',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    Keyboard: {
      resize: 'native',
      style: 'DARK',
    },
  },
};

export default config;
