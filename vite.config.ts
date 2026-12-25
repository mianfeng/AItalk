import { defineConfig } from 'vite';
import { catalog } from './scripts/catalog';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), catalog()],
  // Keep the legacy client on its no-key paths until model calls move server-side.
  define: {
    'process.env.API_KEY': JSON.stringify(''),
    'process.env.DEEPSEEK_API_KEY': JSON.stringify(''),
  },
});
