// Live end-to-end confirmation against the deployed site (playwright.live.config.ts).
// A real browser signs in on the public web interface, books a resource
// through the deployed API and Atlas, sees it in "My bookings", then cancels
// it so repeated runs leave nothing active behind.

import { expect, test } from '@playwright/test';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import jwt from 'jsonwebtoken';
import { CampusHubPage } from '../support/campushub-page';
import { clockPattern, localInput, tomorrow } from '../support/time';

const API_URL: string =
  process.env['LIVE_API_URL'] ?? 'https://campushub-api-zixial3.onrender.com';
const STUDENT = 'live-check';
const RESOURCE = 'Study Room 302';
const DAY_MS = 24 * 60 * 60 * 1000;

function liveToken(): string {
  const secret: string | undefined = process.env['JWT_SECRET'];
  if (secret === undefined || secret.length < 32) {
    throw new Error('Put the production JWT_SECRET in .env.production.local first.');
  }
  return jwt.sign({ role: 'student' }, secret, {
    algorithm: 'HS256',
    subject: STUDENT,
    issuer: 'campushub',
    audience: 'campushub-api',
    expiresIn: '15m',
  });
}

/** A date 7–56 days out that changes every hour, so runs do not collide. */
function bookingDate(): string {
  const offset: number = 7 + (Math.floor(Date.now() / 3_600_000) % 50);
  return new Date(Date.parse(`${tomorrow()}T00:00:00Z`) + offset * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

async function waitForApi(request: APIRequestContext): Promise<void> {
  // Render's free tier sleeps when idle; the first request wakes it.
  await expect
    .poll(
      async (): Promise<number> => {
        const res: APIResponse = await request.get(`${API_URL}/api/v1/health`, {
          timeout: 60_000,
        });
        return res.status();
      },
      { timeout: 150_000, intervals: [5_000] },
    )
    .toBe(200);
}

test('the live API grants CORS to the live frontend only', async ({
  request,
  baseURL,
}): Promise<void> => {
  await waitForApi(request);
  const frontend: string = new URL(baseURL ?? '').origin;
  const allowed: APIResponse = await request.get(`${API_URL}/api/v1/health`, {
    headers: { Origin: frontend },
  });
  expect(allowed.headers()['access-control-allow-origin']).toBe(frontend);

  const other: APIResponse = await request.get(`${API_URL}/api/v1/health`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  expect(other.headers()['access-control-allow-origin']).toBeUndefined();
});

test('a student creates a reservation through the live web interface', async ({
  page,
  request,
}): Promise<void> => {
  const app = new CampusHubPage(page);
  const date: string = bookingDate();

  await test.step('Given the live API is awake', async (): Promise<void> => {
    await waitForApi(request);
  });
  await test.step(`And student "${STUDENT}" signs in on the live site`, async (): Promise<void> => {
    await app.openSignedOut();
    await page.getByLabel('Access token').fill(liveToken());
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Signed in as' }),
    ).toContainText(STUDENT);
  });
  await test.step(`When they book "${RESOURCE}" on ${date} from 10:00 AM to 11:00 AM`, async (): Promise<void> => {
    await app.select(RESOURCE);
    const form = app.bookingForm(RESOURCE);
    await form.getByLabel('Start').fill(localInput(date, '10:00 AM'));
    await form.getByLabel('End').fill(localInput(date, '11:00 AM'));
    await form.getByRole('button', { name: 'Request booking' }).click();
  });
  await test.step('Then the live site confirms the booking as PENDING', async (): Promise<void> => {
    const confirmation = app.bookingForm(RESOURCE).getByRole('status');
    await expect(confirmation).toContainText('Booked');
    await expect(confirmation).toContainText(clockPattern('10:00 AM'));
    await expect(confirmation).toContainText('Status: PENDING');
  });
  await test.step('And it appears in their "My bookings" list', async (): Promise<void> => {
    await expect(app.booking(RESOURCE)).toContainText(clockPattern('10:00 AM'));
  });
  await test.step('Finally they cancel it, leaving nothing active behind', async (): Promise<void> => {
    await app
      .myBookings()
      .getByRole('button', { name: `Cancel reservation for ${RESOURCE}` })
      .click();
    await expect(app.myBookings()).toContainText(`No active bookings for ${STUDENT}`);
  });
});
