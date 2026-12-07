import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Two pages: the editor (index.html, also served for /p/<id>) and the OBS
// browser source (obs.html, served for /obs/<embedId>).
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { index: resolve(__dirname, 'index.html'), obs: resolve(__dirname, 'obs.html') },
    },
  },
  server: {
    proxy: { '/api': 'http://localhost:8097', '/a/': 'http://localhost:8097' },
  },
});
