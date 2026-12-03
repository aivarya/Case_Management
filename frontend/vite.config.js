import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Local staging only: send /api to the backend running on this machine.
    // The production build is served by nginx, which does its own /api routing.
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
