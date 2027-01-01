import { expect, test, type Page } from '@playwright/test';
import { door } from './data.ts';

// Runs after studio.spec.ts, on the flight it recorded.
const box = async (page: Page, what: string) => {
  const b = await page.locator(what).first().boundingBox();
  if (!b) throw new Error(`no ${what}`);
  return b;
};
const end = (b: { y: number; height: number }) => b.y + b.height;
/** As far down as the page goes, whichever part of it scrolls. */
const down = (page: Page) =>
  page.evaluate(() => {
    for (const e of [document.scrollingElement, document.getElementById('content')])
      e?.scrollTo(0, 500);
    return new Promise((r) => requestAnimationFrame(r));
  });

test('the tabs stay in sight while the page scrolls', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  const flight = link?.replace(/\/publish$/, '') ?? '';
  for (const [width, height] of [
    [1440, 600],
    [1000, 600],
    [390, 600],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const path of [
      '/settings?part=recording',
      '/usage',
      `${flight}/charts`,
      `${flight}/sound`,
      `${flight}/shorts`,
      `${flight}/shorts?part=highlight`,
      `${flight}/publish?part=texts`,
    ]) {
      const at = `${path} at ${width}`;
      await page.goto(path);
      await page.locator('.stays-page').waitFor();
      // A short part would not scroll at all, and a column as tall as its neighbour has no room to stick.
      await page.addStyleTag({
        content:
          'main::after { content: ""; flex: none; height: 1000px } .desk { min-height: 2000px }',
      });
      await page.waitForTimeout(400);
      await down(page);
      const row = await box(page, '.stays-page');
      expect(Math.abs(row.y - end(await box(page, '.bar'))), at).toBeLessThan(1);
      // The open one can be pressed: nothing that goes by lies over it.
      const free = await page.locator('.stays-page [aria-selected=true]').evaluate((e) => {
        const r = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      expect(free, at).toBe(true);
      // What sticks as well is under the tabs.
      for (const other of ['.filters', '.highlight-player', '.desk-post', '.stays-column'])
        if (await page.locator(other).count()) {
          const { position } = await page
            .locator(other)
            .first()
            .evaluate((e) => ({ position: getComputedStyle(e).position }));
          if (position === 'sticky')
            expect((await box(page, other)).y, `${other}, ${at}`).toBeGreaterThanOrEqual(
              end(row) - 1,
            );
        }
      await page.screenshot({
        path: `test-results/shots/tabs-${path.replace(/\W+/g, '-').slice(-24)}-${width}.png`,
      });
    }
  }
});

test('six videos to post have one line of tabs, all as wide', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  await page.route('**/api/flights/*/kit', async (route) => {
    const r = await route.fetch();
    const kit = (await r.json()) as { pieces: { file: string }[] };
    const pieces = [
      ['a.md', 'YouTube: Tenerife South to Agadir'],
      ['highlight-a.md', 'Highlight: Tenerife South to Agadir in 108 seconds'],
      ['short-1.md', 'Short 1: the way down from 38,000 feet'],
      ['short-2.md', 'Short 2: from before sunrise to daylight'],
      ['short-3.md', 'Short 3: soft or firm, the landing'],
      ['short-4.md', 'Short 4: the wait, then the takeoff'],
    ].map(([file, title]) => ({ ...kit.pieces[0], file, title }));
    return route.fulfill({ response: r, json: { ...kit, pieces } });
  });
  await page.goto(`${link?.replace(/\/publish$/, '') ?? ''}/publish`);
  const tabs = page.getByRole('tablist', { name: 'What to post' }).getByRole('tab');
  await expect(tabs).toHaveCount(6);
  for (const width of [1720, 1440, 1000, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    const boxes = await tabs.evaluateAll((all) =>
      all.map((e) => ({ y: e.offsetTop, width: Math.round(e.getBoundingClientRect().width) })),
    );
    expect(new Set(boxes.map((b) => b.y)).size, `at ${width}`).toBe(1);
    if (width > 840) expect(new Set(boxes.map((b) => b.width)).size, `at ${width}`).toBe(1);
    await page.screenshot({ path: `test-results/shots/tabs-six-${width}.png` });
  }
  // The last one comes into sight when it is opened.
  const last = page.getByRole('tab', { name: 'Short 4: the wait' });
  await last.click();
  await expect(last).toBeInViewport({ ratio: 0.95 });
});

test('a tab opened from far down shows its part from the start', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto(door());
  await page.goto('/settings');
  await page.locator('#part-claude').waitFor();
  await page.evaluate(() => {
    scrollTo(0, document.body.scrollHeight);
  });
  await page.getByRole('tab', { name: 'Recording' }).click();
  const row = await box(page, '.stays-page');
  const part = await box(page, '#part-recording');
  expect(part.y).toBeGreaterThanOrEqual(end(row));
  expect(part.y).toBeLessThan(end(row) + 40);
});
