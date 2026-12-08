import { defineConfig, devices } from '@playwright/test';
import { config } from 'dotenv';
import { E2E_TIME_ZONE } from './e2e/support/time';

// Live production check: drives the deployed site, nothing local is started.
//   npm run test:live
// Defaults match render.yaml; override with LIVE_URL / LIVE_API_URL. The
// production JWT secret is read from the git-ignored .env.production.local so
// the test can sign in like a real user.
config({ path: '.env.production.local', quiet: true });

const LIVE_URL: string =
  process.env['LIVE_URL'] ?? 'https://campushub-zixial3.onrender.com';

// Playwright requires a default export here; application code uses named exports.
export default defineConfig({
  testDir: './e2e/live',
  testMatch: '**/*.spec.ts',
  workers: 1,
  // Render's free tier sleeps when idle; the first request can take a minute.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: LIVE_URL,
    locale: 'en-US',
    timezoneId: E2E_TIME_ZONE,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
