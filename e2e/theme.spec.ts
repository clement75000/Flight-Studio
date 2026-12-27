import { expect, test, type Page } from '@playwright/test';
import { door } from './data.ts';

// Runs after studio.spec.ts, whose flight it looks at.
const enter = (page: Page) => page.goto(door());
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset['theme']);
const choose = async (page: Page, name: string) => {
  await page.getByRole('radio', { name: new RegExp(`^${name}`) }).check();
};

const PAGES = [
  ['/settings', 'settings'],
  ['/settings?part=appearance', 'appearance'],
  ['/', 'flights'],
  ['/record', 'record'],
  ['FLIGHT', 'log'],
  ['FLIGHT/charts', 'charts'],
  ['FLIGHT/cut', 'cut'],
  ['FLIGHT/sound', 'sound'],
  ['FLIGHT/sound?part=effects', 'effects'],
  ['FLIGHT/sound?part=narration', 'narration'],
  ['FLIGHT/shorts', 'shorts'],
  ['FLIGHT/shorts?part=highlight', 'highlight'],
  ['FLIGHT/publish', 'publish'],
] as const;
type View = (typeof PAGES)[number][1];

for (const [kind, themes, only] of [
  [
    'neutral',
    [
      ['Night', 'night'],
      ['Light', 'light'],
      ['High contrast', 'contrast'],
      ['Suite', 'suite'],
    ],
    null,
  ],
  [
    'coloured',
    [
      ['Blue hour', 'bluehour'],
      ['Cockpit', 'cockpit'],
      ['Taxiway', 'taxiway'],
      ['Dusk', 'dusk'],
      ['Sky', 'sky'],
      ['Dawn', 'dawn'],
    ],
    ['flights', 'record', 'log', 'cut', 'sound', 'publish'],
  ],
] as [string, [string, string][], View[] | null][])
  test(`a ${kind} theme applies at once, everywhere, and stays`, async ({ page, context }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await enter(page);
    expect(await theme(page)).toBe('suite');
    const flight = (
      await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href')
    )?.replace(/\/publish$/, '');
    const other = await context.newPage();
    await other.goto('/record');
    for (const [name, id] of themes) {
      await page.goto('/settings?part=appearance');
      await choose(page, name);
      expect(await theme(page)).toBe(id);
      await expect(other.locator('html')).toHaveAttribute('data-theme', id);
      for (const [path, view] of PAGES.filter(([, x]) => !only || only.includes(x))) {
        await page.goto(path.replace('FLIGHT', flight ?? ''));
        await page.locator('main').waitFor();
        expect(await theme(page), path).toBe(id);
        await page.waitForTimeout(500);
        if (view === 'cut') {
          await page.getByRole('button', { name: /^Rotation/ }).click();
          expect(
            await page.locator('.two-up').evaluate((e) => getComputedStyle(e).backgroundColor),
          ).toBe('rgb(0, 0, 0)');
        }
        await page.screenshot({
          path: `test-results/shots/theme-${id}-${view}.png`,
          fullPage: true,
        });
      }
    }
    expect(errors).toEqual([]);
  });

test('System follows the device, also before the page has started', async ({ page }) => {
  await enter(page);
  await page.goto('/settings?part=appearance');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await theme(page)).toBe('suite');
  await choose(page, 'System');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'suite');
  await page.emulateMedia({ colorScheme: 'light' });
  // Without the app itself, the small script alone sets the theme: there is no flash.
  await page.route('**/assets/*.js', (r) => r.abort());
  await page.reload();
  expect(await theme(page)).toBe('light');
});

test('the chooser works by keyboard, on a phone and with a contrast theme of Windows', async ({
  page,
}) => {
  await enter(page);
  for (const width of [360, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/settings?part=appearance');
    await choose(page, 'Suite');
    await page.getByRole('radio', { name: /^Suite/ }).press('ArrowRight');
    expect(await theme(page)).toBe('night');
    const panel = page.locator('.appearance');
    await panel.screenshot({ path: `test-results/shots/theme-chooser-${width}.png` });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(page.getByText('Your device uses its own contrast colours now.')).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/theme-forced-settings.png', fullPage: true });
  await page.goto('/');
  const href = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  await page.goto(`${href?.replace(/\/publish$/, '')}/cut`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'test-results/shots/theme-forced-cut.png', fullPage: true });
});
