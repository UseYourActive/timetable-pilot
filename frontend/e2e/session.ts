import { expect, type Page } from '@playwright/test';

/** The development planner of compose.override.yaml (keycloak/dev, README "Users and roles"). */
export const STAFF = {
  username: process.env.E2E_USERNAME ?? 'staff.dev',
  password: process.env.E2E_PASSWORD ?? 'dev-staff-password',
};

/** Opens a staff page, which asks for the login first, and logs in as the planner. */
export async function loginAt(page: Page, hash: string): Promise<void> {
  await page.goto(`/#${hash}`);
  await page.getByLabel('Потребителско име').fill(STAFF.username);
  await page.getByLabel('Парола').fill(STAFF.password);
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Изход' })).toBeVisible();
}
