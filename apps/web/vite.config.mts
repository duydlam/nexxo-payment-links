// nexxo-fp: 6ae2e842
/// <reference types='vitest' />
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig(({ mode }) => {
  const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));
  const appRoot = fileURLToPath(new URL('.', import.meta.url));
  const env = { ...loadEnv(mode, workspaceRoot, ''), ...loadEnv(mode, appRoot, '') };
  return {
    root: import.meta.dirname,
    envDir: '../..',
    cacheDir: '../../node_modules/.vite/apps/web',
    define: {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(
        env.VITE_API_BASE_URL || 'http://localhost:3000/api',
      ),
      'import.meta.env.VITE_AUTH_DEMO_ENABLED': JSON.stringify(
        env.VITE_AUTH_DEMO_ENABLED || 'false',
      ),
    },
    server: { port: 4200, host: '0.0.0.0' },
    preview: { port: 4300, host: '0.0.0.0' },
    plugins: [react(), nxReadySignal()],
    build: { outDir: './dist', emptyOutDir: true, reportCompressedSize: true },
    test: {
      name: 'web',
      watch: false,
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts'],
      include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
      reporters: ['default'],
      coverage: { reportsDirectory: './test-output/vitest/coverage', provider: 'v8' as const },
    },
  };
});
