/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * `npm run dev` proxies the API to the Gopherhole server, on :8080 unless PORT says
 * otherwise (in the environment or in the repository's .env).
 * `npm run dev:mock` (mode "mock") serves canned responses from src/mock instead;
 * that code is only reachable when `import.meta.env.DEV` is true, so production
 * builds leave it out.
 */
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
} catch {
  // No .env: the environment is used as it is.
}
const server = `http://localhost:${process.env.PORT || '8080'}`;

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': server,
      '/mcp': server,
      '/demo': server,
      '/bench': server,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
