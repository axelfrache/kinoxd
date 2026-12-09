import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  // co-op and server maps: `npm run dev` in backend/ serves the lobby / relay WebSocket and /api on :8081
  server: { proxy: { '/ws': { target: 'ws://localhost:8081', ws: true }, '/api': { target: 'http://localhost:8081' } } },
});
