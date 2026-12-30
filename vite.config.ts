import { defineConfig } from 'vite';

// base './' so the same build can load from app:// inside a desktop shell later.
export default defineConfig({
  base: './',
  server: { port: 5210, strictPort: true, host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
});
