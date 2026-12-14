import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

export default defineConfig({
  resolve: {alias: {'~': fileURLToPath(new URL('./app', import.meta.url))}},
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    coverage: {
      provider: 'v8',
      include: ['scripts/live-authority.ts', 'scripts/live-services.ts', 'app/features/catalog/**/*.ts', 'app/features/cart/**/*.ts', 'app/features/planner/**/*.ts', 'app/lib/form-request.server.ts', 'app/lib/request-policy.server.ts'],
      exclude: ['app/features/catalog/domain.ts', '**/*.generated.d.ts'],
      reporter: ['text', 'json', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      thresholds: {perFile: true, branches: 85},
    },
  },
});
