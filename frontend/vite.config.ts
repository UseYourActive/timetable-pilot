/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.VITE_BACKEND_URL ?? 'http://localhost:8095';
// The authentication service (ADR 0010) in development mode (quarkus.http.port of timetable-auth).
const auth = process.env.VITE_AUTH_URL ?? 'http://localhost:8097';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': backend,
      '/q': backend,
      '/auth': auth,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/setupTests.ts'],
    // e2e/ holds the Playwright browser tests (npm run e2e), which vitest cannot run.
    include: ['src/**/*.test.{ts,tsx}'],
    // `npm run coverage` writes coverage/lcov.info, which the SonarQube analysis reads (ci.yml)
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/api/schema.d.ts', 'src/**/*.test.{ts,tsx}', 'src/setupTests.ts'],
    },
  },
});
