import os from 'node:os';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** `npm run phone` opens the dev server to your Wi-Fi, so a phone can scan the QR code for real. */
function phoneOrigin(): string {
  if (!process.argv.includes('--host')) return '';
  const addresses = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal);
  const home = addresses.find((a) => a!.address.startsWith('192.168.')) ?? addresses[0];
  return home ? `http://${home.address}:5173` : '';
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __PHONE_ORIGIN__: JSON.stringify(phoneOrigin()) },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true } },
  },
});
