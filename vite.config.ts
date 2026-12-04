import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // Identifier minification triggers intermittent QuickJS memory errors on WebKit 18.
  esbuild: { minifyIdentifiers: false },
  server: { port: 1420, strictPort: true, host: '0.0.0.0' },
  build: { target: ['es2021', 'chrome90', 'safari15'] },
  worker: { format: 'es' },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
});
