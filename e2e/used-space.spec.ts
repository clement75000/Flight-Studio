import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const data = resolve('.data/e2e');
const library = join(data, 'flights');
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });

test('shows what flights take, frees it, and deletes one', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const source = join(data, 'elsewhere', 'Fjords.mp4');
  mkdirSync(join(data, 'elsewhere'), { recursive: true });
  mkdirSync(library, { recursive: true });
  const ffmpeg = process.env['FFMPEG'] ?? 'ffmpeg';
  const film = [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1280x720:rate=30:duration=6',
    '-pix_fmt',
    'yuv420p',
  ];
  execFileSync(ffmpeg, ['-v', 'error', '-y', ...film, source]);
  await page.goto(`/?key=${readFileSync(join(data, 'key'), 'utf8').trim()}`);
  const settings = await page.request.put('/api/settings', {
    data: { library },
    headers: { origin: baseURL ?? '' },
  });
  expect(settings.ok()).toBe(true);
  // One that was recorded here, and is the only copy.
  const only = join(library, 'storage-only');
  for (const d of ['studio', 'video/01-take']) mkdirSync(join(only, d), { recursive: true });
  const title = 'Night mail to Ålesund';
  writeFileSync(join(only, 'studio/flight.json'), JSON.stringify({ title, at: Date.now() }));
  writeFileSync(join(only, 'video/01-take/game.mkv'), Buffer.alloc(3_000_000, 1));

  // Before opening: does it take space, and does it fit?
  await page.goto('/');
  await page.getByRole('button', { name: 'Open footage' }).click();
  await page.getByLabel('Folder or video file').fill(source);
  await page.getByRole('button', { name: 'Look' }).click();
  await expect(page.getByText('The footage takes no extra space')).toBeVisible();
  await shot(page, '14-open-room');
  await page.route('**/api/storage/opening', (r) =>
    r.fulfill({
      json: { copy: 9.3e9, editing: 7e9, free: 14e9, state: 'tight', disk: 'C:', from: 'F:' },
    }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Open footage' }).click();
  await page.getByLabel('Folder or video file').fill(source);
  await page.getByRole('button', { name: 'Look' }).click();
  await expect(page.getByText('9.3 GB are copied to C:')).toBeVisible();
  await expect(page.getByText('With a Flights folder on F:')).toBeVisible();
  await shot(page, '14-open-tight');
  await page.setViewportSize({ width: 360, height: 740 });
  await shot(page, 'phone-open-tight');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.unroute('**/api/storage/opening');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Which film is it?' })).toBeVisible({
    timeout: 60_000,
  });

  await page.goto('/');
  await expect(page.locator('.flights li').filter({ hasText: title })).toContainText('3 MB');
  await shot(page, '14-flights');
  await page.getByRole('link', { name: 'See what takes space' }).click();
  const fjords = page.getByRole('listitem').filter({ hasText: 'Fjords' });
  await expect(fjords.getByText('shared with the original, no extra space')).toBeVisible();
  await page.getByRole('button', { name: 'Free up space in Fjords' }).click();
  const ask = page.getByRole('region', { name: 'Free up space in Fjords' });
  await expect(ask.getByText('Previews and thumbnails')).toBeVisible();
  await ask.getByText(/^Show the \d+ files$/).click();
  await expect(ask.getByText('segments/Fjords.game.mp4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Delete ${title}` }).click();
  const gone = page.getByRole('region', { name: `Delete ${title}` });
  await expect(gone.getByText('This is the only copy of the recording.')).toBeVisible();
  await shot(page, '14-storage');
  for (const theme of ['night', 'light', 'contrast', 'suite']) {
    await page.evaluate((t) => (document.documentElement.dataset['theme'] = t), theme);
    if (theme !== 'suite')
      await page.screenshot({ path: `test-results/shots/14-storage-${theme}.png` });
  }
  for (const [name, width, height] of [
    ['phone', 360, 740],
    ['tablet', 820, 1180],
    ['wide', 2560, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shot(page, `${name}-storage`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      name,
    ).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, a:not(.skip), summary, input')]
        .filter((e) => e.checkVisibility())
        .map((e) => ({ r: e.getBoundingClientRect(), t: e.textContent }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
        .map(({ t }) => t),
    );
    expect(small, name).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Freed by keyboard: the recording stays, and only asking brings the rest back.
  await ask.getByRole('button', { name: /^Remove / }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/freed in Fjords/)).toBeVisible();
  await expect(fjords.getByText('Its editing files were removed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Free up space in Fjords' })).toBeDisabled();
  expect(existsSync(source)).toBe(true);
  await shot(page, '14-storage-freed');
  await fjords.getByRole('link', { name: 'Fjords' }).click();
  await shot(page, '14-flight-freed');
  await page.getByRole('link', { name: 'Cut', exact: true }).click();
  await expect(page.getByText('It opens again once')).toBeVisible();
  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await page.getByRole('button', { name: 'Make them again' }).click();
  await expect(page.getByRole('heading', { name: 'Which film is it?' })).toBeVisible({
    timeout: 60_000,
  });

  await page.goto('/storage');
  await page.getByRole('button', { name: `Delete ${title}` }).click();
  const move = gone.getByRole('button', { name: 'Move to the Recycle Bin' });
  await expect(move).toBeDisabled();
  await gone.getByLabel('Type “delete” to go on').fill('delete');
  await move.click();
  await expect(page.getByText(`${title} is in the Recycle Bin`)).toBeVisible();
  expect(existsSync(only)).toBe(false);
  // The other one has its original, which is said.
  await page.getByRole('button', { name: 'Delete Fjords' }).click();
  await expect(
    page.getByText('The original recording stays where it was opened from'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Move to the Recycle Bin' }).click();
  await expect(page.getByText('Fjords is in the Recycle Bin')).toBeVisible();
  expect(existsSync(source)).toBe(true);
  expect(errors).toEqual([]);
});
