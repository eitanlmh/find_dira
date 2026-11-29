import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.API_URL ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': api, '/demo-img': api },
  },
  preview: { port: 4173, proxy: { '/api': api, '/demo-img': api } },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 800 },
});
