import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.verve.music',
  appName: 'Verve',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'verve-backend-wmnd.onrender.com',
      'music-app-verve-964u.vercel.app',
      'mfiywjuxbqhqrblrioal.supabase.co',
    ],
  },
  android: {
    backgroundColor: '#06080b',
    allowMixedContent: false,
  },
};

export default config;
