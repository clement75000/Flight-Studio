import { expect, test, type Page } from '@playwright/test';
import type { AppState, Job } from '@flight-studio/core';
import { door } from './data.ts';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/setup-${name}.png` });

test('sets up music and the voice from the page', async ({ page }) => {
  // The stand-ins have everything: the page is told that something is missing, and how setting it up goes.
  let job: Partial<Job> | null = null;
  let asked = 0;
  await page.route('**/api/state', async (route) => {
    const r = await route.fetch();
    const s = (await r.json()) as AppState;
    const missing = {
      state: 'warn',
      text: 'Not set up: films keep their own sound only',
      fix: 'Set up downloads about 20 MB of Python packages, for this app only.',
      setup: 'music',
    };
    const tools = s.tools.map((c) => (c.id === 'music' ? { ...c, ...missing } : c));
    const base = { id: 'x', flight: 'pc:', kind: 'setup-music', at: 1, progress: null, error: '' };
    const jobs = job ? [{ ...base, ...job }] : [];
    await route.fulfill({ response: r, json: { ...s, tools, jobs } });
  });
  await page.route('**/api/setup/music', async (route) => {
    asked++;
    job = { state: 'running', text: 'Downloading numpy' };
    await route.fulfill({ json: job });
  });
  await page.goto(door());
  await page.goto('/settings?part=computer');
  const row = page.getByRole('listitem').filter({ hasText: 'Music and voice' });
  await shot(page, 'offered');
  await row.getByRole('button', { name: 'Set up: Music and voice' }).click();
  await expect(row.getByRole('status')).toContainText('Downloading numpy');
  await expect(row.getByRole('button', { name: 'Stop' })).toBeVisible();
  await shot(page, 'running');

  job = { state: 'failed', text: '', error: 'The packages could not be downloaded.' };
  await page.reload();
  await expect(row.getByRole('alert')).toContainText('could not be downloaded');
  const again = row.getByRole('button', { name: 'Try again: Music and voice' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect((await again.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await shot(page, `failed-${width}`);
  }
  await again.click();
  await expect(row.getByRole('status')).toBeVisible();
  expect(asked).toBe(2);
});
