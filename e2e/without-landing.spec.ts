import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { data, door } from './data.ts';

test('nothing is asked of Claude after landing, when that is the choice', async ({
  page,
  baseURL,
}) => {
  const library = join(data, 'flights');
  mkdirSync(library, { recursive: true });
  await page.goto(door());
  const settings = await page.request.put('/api/settings', {
    data: { library },
    headers: { origin: baseURL ?? '' },
  });
  expect(settings.ok()).toBe(true);

  await page.goto('/record');
  const nothing = page.getByRole('radio', { name: /^Nothing/ });
  const landing = page.locator('.fold').filter({ hasText: 'When you land' }).locator('summary');
  await landing.click();
  await nothing.check();
  await page.reload();
  await expect(landing).toContainText('Nothing');
  await page.getByLabel('Name of the flight').fill('By hand');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('Picture, sound and flight data are recorded.')).toBeVisible();
  // The count beside the key says that the mark is there.
  const mark = page.getByRole('button', { name: /^Mark this moment/ });
  await mark.click();
  await expect(mark).toHaveAccessibleName(/1 marked/);
  await page.waitForTimeout(5000);
  // Stop only asks, and pressed twice it still films.
  await page.getByRole('button', { name: 'Stop recording' }).dblclick();
  await expect(page.getByRole('button', { name: 'Yes, stop now' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Recording' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await page.getByRole('button', { name: 'Yes, stop now' }).click();
  const last = page.getByRole('region', { name: 'Your last recording' });
  await expect(last.getByText('Preparing the footage')).toBeVisible();
  await expect(last.getByText('First cut by Claude')).toBeHidden();
  await last.getByRole('link', { name: 'Open the flight' }).click();

  const make = page.getByRole('button', { name: 'Make a first cut' });
  await expect(make).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(1500);
  await expect(make).toBeEnabled();
  await make.click();
  await expect(page.getByLabel('Timeline').getByRole('listitem')).toHaveCount(5, {
    timeout: 45_000,
  });

  // One press goes from the footage to the film.
  await page.goto('/record');
  await landing.click();
  await page.getByRole('radio', { name: /^The finished film/ }).check();
  await page.getByLabel('Name of the flight').fill('All the way');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByText('Picture, sound and flight data are recorded.')).toBeVisible();
  await page.waitForTimeout(9000);
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await page.getByRole('button', { name: 'Yes, stop now' }).click();
  await expect(last.getByText('Rendering the film')).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/12-film-by-itself.png', fullPage: true });
  await last.getByRole('link', { name: 'Watch the film' }).click({ timeout: 60_000 });
  await expect(page.getByLabel('The film', { exact: true })).toBeVisible();

  // Put back under Settings, where a change waits for its Save key.
  await page.goto('/settings');
  await page.getByRole('radio', { name: /^First cut and a critic/ }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeHidden();
});
