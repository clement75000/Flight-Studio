import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { data, door } from './data.ts';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });

/** Flights with requests of the last weeks, as the studio writes them. */
function flights(library: string) {
  const day = 86_400_000;
  const noon = new Date().setHours(0, 1, 0, 0);
  const names = [
    'Hudson at blue hour',
    'Innsbruck in the föhn',
    'A long way north to Svolvær',
    'Lisbon by the river',
    'Night freight to Reykjavík',
  ];
  names.forEach((title, f) => {
    const dir = join(library, `usage-${f}`, 'studio');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'flight.json'), JSON.stringify({ title, at: noon - f * 9 * day }));
    const rows = ['First cut', 'Note to the editor', 'Critic', 'Publish kit'].map((what, i) => {
      const split = { in: 1200 + i, out: 5400 * (i + 1), read: 210_000 * (f + 1), write: 38_000 };
      return {
        what,
        model: i === 1 ? 'claude-sonnet-5-6' : 'claude-opus-5-6',
        tokens: split.in + split.out + split.read + split.write,
        cost: 0.4 + i * 0.9,
        at: noon - f * 9 * day - i * day,
        ...(f === 2 ? {} : { split }),
      };
    });
    writeFileSync(join(dir, 'spent.jsonl'), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  });
}
const limits = () => {
  const at = Date.now();
  writeFileSync(
    join(data, 'limits.json'),
    JSON.stringify([
      { kind: 'overage', status: 'rejected', used: null, resets: null, at },
      { kind: 'seven_day', status: 'allowed_warning', used: 0.81, resets: at + 2e8, at },
      { kind: 'five_hour', status: 'allowed', used: 0.42, resets: at + 7e6, at },
      { kind: 'seven_day_opus', status: 'allowed', used: 0.2, resets: at - 1000, at: at - 9e8 },
    ]),
  );
};

test('shows what Claude used', async ({ page, baseURL }) => {
  // What is asked "today" must still be today at the end: near midnight, the test waits for the new day.
  const left = new Date().setHours(24, 0, 0, 0) - Date.now();
  if (left < 60_000) {
    test.setTimeout(170_000);
    await page.waitForTimeout(left + 1000);
  }
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  const library = join(data, 'flights');
  mkdirSync(library, { recursive: true });
  await page.goto(door());
  const settings = (monthly: number | null) =>
    page.request.put('/api/settings', {
      data: { library, monthly },
      headers: { origin: baseURL ?? '' },
    });
  expect((await settings(5)).ok()).toBe(true);
  flights(library);
  rmSync(join(data, 'limits.json'), { force: true });

  await page.goto('/');
  await page.getByRole('link', { name: 'Usage' }).click();
  await page.getByRole('tab', { name: 'Limits' }).click();
  await expect(page.getByText('Not known yet. Claude Code tells them only')).toBeVisible();
  await shot(page, '12-usage-unknown');
  limits();
  await page.reload();
  await expect(page.getByText('42% used')).toBeVisible();
  await expect(page.getByText(/^Starts over .*, in /).first()).toBeVisible();
  await expect(page.getByText(/^Not known since it started over/)).toBeVisible();
  await shot(page, '12-usage-limits');
  await page.getByRole('tab', { name: 'What was used' }).click();
  // A closed tab hides no limit that is close.
  await expect(page.getByRole('tab', { name: 'Limits' })).toContainText('nearly used up');
  await expect(page.getByText(/Costs are estimates at API prices/)).toBeVisible();
  await expect(page.getByText('Not split', { exact: true })).toBeVisible();

  // One day at a time, by keyboard and by pointer.
  const day = page.getByRole('slider', { name: 'Choose a day' });
  const today = await day.getAttribute('aria-valuetext');
  await day.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(day).not.toHaveAttribute('aria-valuetext', today ?? '');
  const box = await day.boundingBox();
  if (!box) throw new Error('no chart');
  for (const n of [0, 14, 29]) {
    await page.mouse.click(box.x + ((n + 0.5) / 30) * box.width, box.y + 40);
    await expect(day).toHaveValue(String(n));
  }
  await expect(day).toHaveAttribute('aria-valuetext', today ?? '');
  await shot(page, '12-usage');
  await expect(page.getByText('Compared with the 30 days before')).toBeVisible();
  for (const theme of ['night', 'light', 'contrast', 'bluehour', 'suite']) {
    await page.evaluate((t) => (document.documentElement.dataset['theme'] = t), theme);
    if (theme !== 'suite')
      await page.screenshot({ path: `test-results/shots/12-usage-${theme}.png` });
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await page.screenshot({ path: 'test-results/shots/12-usage-forced.png' });
  await page.emulateMedia({ forcedColors: 'none' });
  for (const [name, width, height] of [
    ['phone', 360, 740],
    ['phone-wide', 800, 375],
    ['tablet', 820, 1180],
    ['wide', 2560, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shot(page, `${name}-usage`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      name,
    ).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, a:not(.skip), summary')]
        .filter((e) => e.checkVisibility())
        .map((e) => ({ r: e.getBoundingClientRect(), t: e.textContent }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
        .map(({ t }) => t),
    );
    expect(small, name).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // One flight alone, in another measure: every part follows, and the address keeps it.
  await page.getByRole('button', { name: /^Tokens/ }).click();
  await page.getByRole('button', { name: /^Hudson at blue hour/ }).click();
  const chosen = page.getByRole('button', { name: 'Stop showing only Flight: Hudson' });
  await expect(page.getByRole('button', { name: /^Requests 4/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Innsbruck/ })).toBeVisible();
  await page.reload();
  await expect(chosen).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tokens/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('link', { name: 'Open the flight' })).toBeVisible();
  // While the answer is on its way, what was there stays in sight.
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await page.route('**/api/usage?*', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: /^Critic/ }).click();
  await expect(page.locator('.usage')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('heading', { name: 'Last 30 days' })).toBeVisible();
  answer();
  await expect(page.getByRole('button', { name: /^Requests 1/ })).toBeVisible();
  await page.unroute('**/api/usage?*');
  await shot(page, '12-usage-chosen');
  await page.getByRole('button', { name: 'Show everything' }).click();
  await expect(chosen).toBeHidden();
  await page.getByRole('button', { name: '7 days' }).click();
  await shot(page, '12-usage-week');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(day).toHaveAttribute('max', '89');
  await shot(page, '12-usage-quarter');

  await page.getByRole('button', { name: 'All time' }).click();
  await expect(page.getByRole('heading', { name: 'All time' })).toBeVisible();
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Choose an hour' })).toHaveAttribute('max', '23');
  await shot(page, '12-usage-today');

  // The month's amount only tells. It is changed under Settings, and is told where Claude is asked too.
  await expect(page.getByText(/Nothing is blocked/)).toBeVisible();
  await page.goto('/record');
  await expect(page.getByText('You are past your amount for this month').first()).toBeVisible();
  await page.goto('/usage?part=limits');
  await page.getByRole('link', { name: 'Change in Settings' }).click();
  await page.getByLabel('Tell me when a month passes, in dollars').fill('');
  await shot(page, '12b-settings');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status').getByText('Settings saved')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeHidden();
  // What is typed stays when something else changes meanwhile, and when another page is looked at.
  const style = page.getByLabel('Your house style');
  const before = await style.inputValue();
  await style.fill('Slow and quiet.');
  const other = await page.request.put('/api/settings', {
    data: { landing: 'cut' },
    headers: { origin: baseURL ?? '' },
  });
  expect(other.ok()).toBe(true);
  await expect(page.getByRole('radio', { name: /^First cut Claude/ })).toBeChecked();
  await expect(style).toHaveValue('Slow and quiet.');
  await page.getByRole('link', { name: 'See what Claude used' }).click();
  await page.getByRole('tab', { name: 'Limits' }).click();
  await page.getByRole('link', { name: 'Change in Settings' }).click();
  await expect(style).toHaveValue('Slow and quiet.');
  await page.getByRole('button', { name: 'Undo the changes' }).click();
  await expect(style).toHaveValue(before);
  await page.getByRole('radio', { name: /^First cut and a critic/ }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeHidden();
  await page.getByRole('link', { name: 'See what Claude used' }).click();
  await page.getByRole('tab', { name: 'Requests' }).click();
  await expect(page.getByRole('heading', { name: 'Requests, newest first' })).toBeVisible();
  await shot(page, '12-usage-requests');
  await page.getByRole('button', { name: 'Costliest' }).click();
  await expect(page.getByRole('heading', { name: 'Requests, costliest first' })).toBeVisible();
  await expect(page.locator('.requests .price').first()).toHaveText('$3.10');
  await page.getByRole('tab', { name: 'Limits' }).click();
  await expect(page.getByRole('heading', { name: 'Your own limits' })).toBeVisible();
  await expect(page.getByText(/Nothing is blocked/)).toBeHidden();
  expect(errors).toEqual([]);
});
