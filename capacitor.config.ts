import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.lovable.56ca72fb10ff4d66aaa59f4252cc9025',
  appName: 'Nachtschicht',
  webDir: 'dist',
  server: {
    // The store app always loads the published site, so it can never run an outdated copy of the web code.
    url: 'https://nachtschicht-kaiserslautern.app',
  },
  plugins: {
    App: {
      // Register custom URL scheme for deep linking (payment returns etc.)
      url: 'nachtschicht',
    },
  },
};

export default config;
