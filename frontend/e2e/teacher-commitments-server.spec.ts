import { expect, test, type APIRequestContext } from '@playwright/test';
import type { TeacherWeeklyCommitments, WeeklyCommitment } from '../src/api/client';
import { WEEKDAYS } from '../src/lib/format';
import { expectNoSeriousViolations } from './axe';
import { watchApi } from './server';
import { loginAsStaff, staffToken } from './staff';

/**
 * Staff free the hours of a commitment and take it back (F6, R11, #900). Client, server and database are real; only
 * the login is answered by staff.ts. The other tests plan with the same data, so the decision is put back also when
 * a step fails.
 */
const PATH = '/api/teacher-commitments';
const headers = () => ({ authorization: `Bearer ${staffToken()}` });

async function read(request: APIRequestContext): Promise<TeacherWeeklyCommitments[]> {
  const response = await request.get(PATH, { headers: headers() });
  expect(response.status(), `GET ${PATH}`).toBe(200);
  return (await response.json()) as TeacherWeeklyCommitments[];
}

test.describe('the commitments of the perfokarta', () => {
  let teacher: string;
  let commitment: WeeklyCommitment;

  const stored = async (request: APIRequestContext) =>
    (await read(request))
      .find((t) => t.teacher === teacher)
      ?.commitments.find((c) => c.liftable && c.day === commitment.day && c.from === commitment.from && c.to === commitment.to)
      ?.lifted;

  test.beforeEach(async ({ request }) => {
    const found = (await read(request))
      .flatMap((t) => t.commitments.map((c) => ({ teacher: t.teacher, commitment: c })))
      .find(({ commitment: c }) => c.liftable && !c.lifted && c.notes.length > 0);
    if (!found) throw new Error('No teacher of the newest dataset has a noted commitment that can be lifted');
    ({ teacher, commitment } = found);
  });

  test.afterEach(async ({ request }) => {
    if (!commitment) return;
    const { day, from, to, lifted } = commitment;
    const response = await request.put(PATH, { headers: headers(), data: { teacher, day, from, to, lifted } });
    expect(response.status(), 'decision put back after the test').toBe(200);
  });

  test('staff read the note, free the hours and take it back', async ({ page, request }) => {
    const onlyServer = watchApi(page);
    await loginAsStaff(page);
    await page.goto('/#teachers');
    await page.getByRole('combobox', { name: 'Преподавател' }).fill(teacher);
    await page.getByRole('option', { name: teacher, exact: true }).first().click();

    const list = page.getByRole('region', { name: 'От перфокартата' });
    const time = `${WEEKDAYS[commitment.day]}, ${commitment.from}–${commitment.to}`;
    const control = list.getByRole('switch', { name: `Не е заетост: ${time}` }).first();
    await expect(list.getByText(commitment.notes[0]).first()).toBeVisible();
    await expect(control).not.toBeChecked();
    await expectNoSeriousViolations(page);

    await control.click();
    await expect(control).toBeEnabled();
    await expect(control).toBeChecked();
    expect(await stored(request), 'stored after the switch is on').toBe(true);

    await control.click();
    await expect(control).toBeEnabled();
    await expect(control).not.toBeChecked();
    expect(await stored(request), 'stored after the switch is off').toBe(false);
    await onlyServer();
  });
});
