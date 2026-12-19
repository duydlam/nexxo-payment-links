// nexxo-fp: f8b3dc42
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/api',
  test: {
    name: 'api',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    passWithNoTests: false,
    reporters: ['default'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/*.{spec,test}.*', '**/*.d.ts', 'src/testing.ts'],
      thresholds: { lines: 80, statements: 77, branches: 73, functions: 75 },
      reporter: ['text', 'html'],

      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
  },
}));
