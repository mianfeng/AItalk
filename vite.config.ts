import { defineConfig } from 'vite';
import { catalog } from './scripts/catalog';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    catalog(),
    {
      name: 'wayword-public-client-config',
      configResolved({ env }) {
        const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (key && !key.startsWith('sb_publishable_')) {
          throw Error('Only a Supabase publishable key may be included in the browser build.');
        }
      },
    },
  ],
  // Keep the legacy client on its no-key paths until model calls move server-side.
  define: {
    'process.env.API_KEY': JSON.stringify(''),
    'process.env.DEEPSEEK_API_KEY': JSON.stringify(''),
  },
});
