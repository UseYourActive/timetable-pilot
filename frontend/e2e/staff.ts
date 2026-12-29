import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { components } from '../src/api/auth';

const TOKEN_FILE = fileURLToPath(new URL('../../.run/staff-token', import.meta.url));
/** The command that starts the server and the client and writes the token file. */
export const SETUP = 'node tools/workspace/setup.mjs --frontend';

/** A staff token that the running server trusts: E2E_STAFF_TOKEN, or the one the workspace setup wrote. */
export function staffToken(): string {
  if (process.env.E2E_STAFF_TOKEN) return process.env.E2E_STAFF_TOKEN;
  try {
    return readFileSync(TOKEN_FILE, 'utf8').trim();
  } catch (cause) {
    throw new Error(`No staff token in .run/staff-token: set E2E_STAFF_TOKEN or run ${SETUP}`, { cause });
  }
}

/**
 * Logs in through the form of the client. Only the two calls of the authentication service, which the workspace does
 * not start, are answered here; the server checks the real token with every other call.
 */
export async function loginAsStaff(page: Page): Promise<void> {
  const session: components['schemas']['Session'] = { accessToken: staffToken(), expiresIn: 3600, roles: ['staff'] };
  let loggedIn = false;
  // As the real service: there is nothing to renew before the login, so the client shows its form.
  await page.route('**/auth/refresh', (route) =>
    loggedIn ? route.fulfill({ json: session }) : route.fulfill({ status: 401, json: { title: 'No session', status: 401 } }),
  );
  await page.route('**/auth/login', (route) => {
    loggedIn = true;
    return route.fulfill({ json: session });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await page.getByLabel('Потребителско име').fill('staff');
  await page.getByLabel('Парола').fill('not checked');
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Изход' })).toBeVisible();
}
