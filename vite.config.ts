import { defineConfig } from 'vite';

// base './' so the same build can load from app:// inside a desktop shell later.
export default defineConfig({
  base: './',
  server: { port: 5210, strictPort: true, host: '127.0.0.1' },
  // Hosts of a private Tailscale network, for driving on another machine. Still bound to this one.
  preview: { host: '127.0.0.1', allowedHosts: ['.ts.net'] },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
});
