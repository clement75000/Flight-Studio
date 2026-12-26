import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Runs after studio.spec.ts, on the flight it recorded.
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/chat-${name}.png` });
const open = async (page: Page, path = '/cut') => {
  await page.goto(`/?key=${readFileSync('.data/e2e/key', 'utf8').trim()}`);
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  await page.goto(`${link?.replace(/\/publish$/, '') ?? ''}${path}`);
};
const chats = (page: Page) => page.getByRole('button', { name: /^Chats/ });
const list = (page: Page) => page.getByRole('group', { name: 'Conversations' });
/** Whether a click would reach it, with nothing on top. The side of the cutting room scrolls by itself. */
const free = async (page: Page, name: string) => {
  const key = page.getByRole('button', { name, exact: true });
  await key.scrollIntoViewIfNeeded();
  return reached(page, name);
};
const reached = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).evaluate((e) => {
    const r = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });

test('shows what Claude did, and goes on with it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await chats(page).click();
  // Every request made so far is there, the shot plan of before the flight too.
  for (const name of [/^First cut/, /^Shorter taxi/, /^The critic/, /^Publish kit/, /^Shot plan/])
    await expect(list(page).getByRole('button', { name })).toBeVisible();
  await shot(page, '01-list');
  await list(page)
    .getByRole('button', { name: /^First cut/ })
    .click();
  const cut = page.getByRole('region', { name: 'First cut' });
  await expect(cut).toBeFocused();
  await expect(cut.getByText('A short hop with the sun behind the wing.').first()).toBeVisible();
  await expect(cut.getByText(/The edit engine refused this cut/)).toBeAttached();
  await cut.getByText('Everything Claude was sent').first().click();
  await expect(cut.getByText('Rules of the cut.').first()).toBeAttached();
  expect(await free(page, 'Play')).toBe(true);
  await shot(page, '02-window');

  // Keys pressed in a window are not the cutting room's.
  const clips = page.getByLabel('Timeline').getByRole('listitem');
  const before = await clips.count();
  await cut.getByRole('button', { name: 'Close First cut' }).focus();
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await expect(clips).toHaveCount(before);

  // A reply proposes. The film changes only in the cutting room.
  await cut.getByLabel('Your reply').fill('A shorter taxi please');
  await cut.getByLabel('Your reply').press('Control+Enter');
  await expect(cut.getByText('There are 2 ways to choose from.')).toBeVisible();
  await expect(cut.getByRole('status')).toHaveText('Claude has answered');
  await cut.getByRole('button', { name: 'Open your editor' }).click();
  const proposal = page.getByRole('region', { name: 'Claude’s proposal' });
  await expect(proposal).toBeVisible();
  expect(await free(page, 'Accept 2 changes')).toBe(true);
  expect(await free(page, 'Play')).toBe(true);
  await shot(page, '03-proposal');
  await proposal.getByRole('button', { name: 'Leave it as it is' }).click();
  await expect(clips).toHaveCount(before);

  // A question is answered bit by bit. Closed, it goes on.
  await chats(page).click();
  await page.getByLabel('Ask Claude about this flight').fill('Tell me slowly, what is best?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const talk = page.getByRole('region', { name: /^Question/ });
  await expect(talk.getByRole('heading', { name: 'What the flight shows' })).toBeVisible();
  await expect(talk.getByText('Claude is', { exact: false }).last()).toBeVisible();
  await shot(page, '04-answering');
  await page.keyboard.press('Escape');
  await expect(talk).toBeHidden();
  await expect(chats(page)).toBeFocused();
  await chats(page).click();
  await list(page)
    .getByRole('button', { name: /^Tell me slowly/ })
    .click();
  await expect(talk.getByRole('link', { name: 'the approach chart' })).toBeVisible();
  await expect(talk.getByText('<b>no page of its own</b>')).toBeVisible();
  await expect(talk.getByRole('table')).toBeVisible();
  await expect(talk.getByText('$0.25').first()).toBeVisible();
  await shot(page, '05-answer');
  await talk.getByLabel('Your reply').fill('More, slowly');
  await talk.getByRole('button', { name: 'Send' }).click();
  await talk.getByRole('button', { name: 'Stop' }).click();
  await expect(talk.getByText('You stopped it.')).toBeVisible();

  // Size and place, by keyboard and by pointer, are remembered with the open windows.
  const edge = page.getByRole('separator', { name: 'Size of the conversations' });
  const size = async () => Number(await edge.getAttribute('aria-valuenow'));
  const first = await size();
  await edge.press('ArrowRight');
  expect(await size()).toBe(first - 24);
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x - 36, box.y + 300);
  await page.mouse.up();
  expect(await size()).toBeGreaterThan(first);
  // They are docked at the right edge, and hide behind it.
  const dock = page.getByRole('complementary', { name: 'Conversations with Claude' });
  const right = async () => {
    const b = (await dock.boundingBox())!;
    return [Math.round(b.x + b.width), Math.round(b.width)] as const;
  };
  expect((await right())[0]).toBe(1440);
  await page.getByRole('button', { name: 'Hide the chats' }).click();
  await expect(cut).toBeHidden();
  const back = page.getByRole('button', { name: 'Show 2 chats' });
  await expect(back).toBeFocused();
  expect(await right()).toEqual([1440, 45]);
  await page.reload();
  expect(await free(page, 'Play')).toBe(true);
  await shot(page, '06-hidden');
  await back.click();
  await expect(cut).toBeVisible();
  await expect(talk).toBeVisible();
  expect(await free(page, 'Play')).toBe(true);
  for (const theme of ['light', 'night', 'contrast']) {
    await page.evaluate((t) => {
      document.documentElement.dataset['theme'] = t;
    }, theme);
    await cut.getByRole('log').hover();
    await shot(page, `07-${theme}`);
  }
  await chats(page).click();
  await page.getByRole('button', { name: 'Close all windows' }).click();
  await expect(cut).toBeHidden();
  expect(errors).toEqual([]);
});

for (const [name, width, height] of [
  ['phone', 360, 740],
  ['phone-wide', 800, 375],
  ['tablet', 820, 1180],
  ['small-window', 1024, 720],
  ['laptop', 1280, 720],
] as const)
  test(`the chat fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await chats(page).click();
    await shot(page, `${name}-list`);
    const inside = await list(page).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    });
    expect(inside).toBe(true);
    await list(page)
      .getByRole('button', { name: /^Tell me slowly/ })
      .click();
    const talk = page.getByRole('region', { name: /^Question/ });
    await expect(talk.getByRole('table').first()).toBeVisible();
    await expect(talk.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 });
    await shot(page, name);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('.chat-dock button, .chat-dock summary, .chats-key')]
        .filter((e) => e.checkVisibility({ visibilityProperty: true }))
        .map((e) => ({ r: e.getBoundingClientRect(), t: e.textContent }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
        .map(({ t }) => t),
    );
    expect(small).toEqual([]);
    // Beside the page, the windows leave the room its keys.
    if (width > 800) expect(await reached(page, 'Play')).toBe(true);
    await talk.getByRole('button', { name: /^Close/ }).click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });
