import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.{ts,tsx}',
      'bench/src/**/*.test.ts',
      'deploy/gce/**/*.test.ts',
    ],
    passWithNoTests: true,
    // Several tests render the demo site's 250 KB pages many times over. They finish in
    // about a second on an idle machine and can pass 5 seconds on a busy one.
    testTimeout: 30_000,
  },
});
