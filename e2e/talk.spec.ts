import { expect, test, type Page } from '@playwright/test';
import type { AppState, ChatView, Job } from '@flight-studio/core';
import { door } from './data.ts';

// Runs after studio.spec.ts, on the flight it recorded.
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/chat-${name}.png` });
const open = async (page: Page, path = '/cut') => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  await page.goto(`${link?.replace(/\/publish$/, '') ?? ''}${path}`);
};
const claude = (page: Page) => page.locator('#claude');
const tab = (page: Page, name: string | RegExp) =>
  page.getByRole('group', { name: 'What to show' }).getByRole('button', { name });
const list = (page: Page) => page.getByRole('group', { name: 'Conversations' });
/** Whether a click would reach it, with nothing on top. The panel scrolls by itself. */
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
  await tab(page, 'Earlier').click();
  // Every request made so far is there, the shot plan of before the flight too. The critic came twice:
  // by itself after landing, and when asked.
  for (const name of [/^First cut/, /^Shorter taxi/, /^The critic/, /^Publish kit/, /^Shot plan/])
    await expect(list(page).getByRole('button', { name }).first()).toBeVisible();
  await expect(list(page).getByRole('button', { name: /^The critic/ })).toHaveCount(2);
  await shot(page, '01-earlier');
  await list(page)
    .getByRole('button', { name: /^First cut/ })
    .click();
  const cut = page.getByRole('region', { name: 'First cut' });
  await expect(cut.getByText('A short hop with the sun behind the wing.').first()).toBeVisible();
  await expect(cut.getByText(/The edit engine refused this cut/)).toBeAttached();
  await cut.getByText('Everything Claude was sent').first().click();
  await expect(cut.getByText('Rules of the cut.').first()).toBeAttached();
  expect(await free(page, 'Play')).toBe(true);
  await shot(page, '02-chat');

  // Keys pressed in the panel are not the cutting room's.
  const clips = page.getByLabel('Timeline').getByRole('listitem');
  const before = await clips.count();
  await page.getByRole('button', { name: 'Hide Claude' }).focus();
  await page.keyboard.press('s');
  await page.keyboard.press('Delete');
  await expect(clips).toHaveCount(before);

  // A reply proposes, and what it proposes is shown at once. The film changes only when it is accepted.
  await page.getByLabel('Your reply').fill('A shorter taxi please');
  await page.getByLabel('Your reply').press('Control+Enter');
  const proposal = page.getByRole('region', { name: 'Claude’s proposal' });
  await expect(proposal).toBeVisible();
  await expect(claude(page).getByRole('status')).toHaveText('Claude has answered');
  // The title it would write is the one accepted before: only what changes the film is proposed.
  expect(await free(page, 'Accept this change')).toBe(true);
  expect(await free(page, 'Play')).toBe(true);
  await expect(page.getByRole('button', { name: 'Claude, 1 change waits' })).toBeVisible();
  await tab(page, 'Chat').click();
  await expect(cut.getByText('1 change is proposed.')).toBeVisible();
  await cut.getByRole('button', { name: 'Look at what waits' }).click();
  await shot(page, '03-proposal');
  // The log keeps its room for the picture, but for something that waits. Hidden there, it stays so.
  const pages = page.getByRole('navigation', { name: 'Flight' });
  await pages.getByRole('link', { name: 'Log' }).click();
  await expect(proposal).toBeVisible();
  await page.getByRole('button', { name: 'Hide Claude' }).click();
  await pages.getByRole('link', { name: 'Publish' }).click();
  await expect(claude(page)).toBeHidden();
  await pages.getByRole('link', { name: 'Cut' }).click();
  await proposal.getByRole('button', { name: 'Reject all' }).click();
  await expect(proposal).toBeHidden();
  await expect(clips).toHaveCount(before);
  // A slip of the hand is taken back with one press.
  await expect(claude(page).getByText('You rejected 1 change.')).toBeVisible();
  await shot(page, '03b-rejected');
  await claude(page).getByRole('button', { name: 'Bring back' }).click();
  await expect(proposal.getByRole('button', { name: 'Accept this change' })).toBeVisible();
  await expect(claude(page).getByText('You rejected 1 change.')).toBeHidden();
  await proposal.getByRole('button', { name: 'Reject all' }).click();
  await expect(proposal).toBeHidden();
  await pages.getByRole('link', { name: 'Log' }).click();
  await expect(claude(page)).toBeHidden();
  await shot(page, '03c-log');
  await page.locator('#claude-key').click();
  await expect(claude(page)).toBeVisible();
  await page.getByRole('button', { name: 'Hide Claude' }).click();
  await pages.getByRole('link', { name: 'Cut' }).click();
  await expect(claude(page)).toBeVisible();

  // A question is answered bit by bit. Hidden, it goes on.
  await tab(page, 'Earlier').click();
  await page.getByRole('button', { name: 'Start a new conversation' }).click();
  await page.getByLabel('Tell Claude what to change').fill('Tell me slowly, what is best?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const talk = page.getByRole('region', { name: /Tell me slowly/ });
  await expect(talk.getByRole('heading', { name: 'What the flight shows' })).toBeVisible();
  await expect(claude(page).getByText('Claude is', { exact: false }).last()).toBeVisible();
  await shot(page, '04-answering');
  await page.keyboard.press('Escape');
  await expect(talk).toBeHidden();
  const key = page.locator('#claude-key');
  await expect(key).toBeFocused();
  await key.click();
  await expect(talk.getByRole('link', { name: 'the approach chart' })).toBeVisible();
  await expect(talk.getByText('<b>no page of its own</b>')).toBeVisible();
  await expect(talk.getByRole('table')).toBeVisible();
  await expect(talk.getByText('$0.25').first()).toBeVisible();
  await shot(page, '05-answer');
  await page.getByLabel('Your reply').fill('More, slowly');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await claude(page).getByRole('button', { name: 'Stop' }).click();
  await expect(talk.getByText('You stopped it.')).toBeVisible();

  // Its size, by keyboard and by pointer, and whether it is open are remembered.
  const edge = page.getByRole('separator', { name: 'Size of this panel' });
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
  const chosen = await size();
  await page.reload();
  await expect(talk).toBeVisible();
  expect(await size()).toBe(chosen);
  for (const theme of ['light', 'night', 'contrast']) {
    await page.evaluate((t) => {
      document.documentElement.dataset['theme'] = t;
    }, theme);
    await talk.getByRole('log').hover();
    await shot(page, `07-${theme}`);
  }
  await page.getByRole('button', { name: 'Hide Claude' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(claude(page)).toBeHidden();
  expect(errors).toEqual([]);
});

for (const [name, width, height] of [
  ['phone', 360, 740],
  ['phone-wide', 800, 375],
  ['tablet', 820, 1180],
  ['small-window', 1024, 720],
  ['laptop', 1280, 720],
] as const)
  test(`Claude’s panel fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    // Beside the page it is there. Under or over it, it comes when asked.
    if (width < 1180) {
      await expect(claude(page)).toBeHidden();
      await page.locator('#claude-key').click();
    }
    await tab(page, 'Earlier').click();
    await shot(page, `${name}-earlier`);
    await list(page)
      .getByRole('button', { name: /^Tell me slowly/ })
      .click();
    const talk = page.getByRole('region', { name: /Tell me slowly/ });
    await expect(talk.getByRole('table').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await shot(page, name);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('.claude button, .claude summary, .claude-key')]
        .filter((e) => e.checkVisibility({ visibilityProperty: true }))
        .map((e) => ({ r: e.getBoundingClientRect(), t: e.textContent }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
        .map(({ t }) => t),
    );
    expect(small).toEqual([]);
    // Beside or under the page, it leaves the room its keys.
    if (width > 800) expect(await reached(page, 'Play')).toBe(true);
    await page.getByRole('button', { name: 'Hide Claude' }).click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

test('shows how a part that was asked for is installed', async ({ page }) => {
  // The stand-ins have everything: the page is told that music is missing and was asked for.
  let job: Partial<Job> | null = { state: 'running', text: 'Downloading numpy' };
  let missing = true;
  await page.route('**/api/state', async (route) => {
    const r = await route.fetch();
    const s = (await r.json()) as AppState;
    const base = { id: 'x', flight: 'pc:', kind: 'setup-music', at: 1, progress: null, error: '' };
    await route.fulfill({
      response: r,
      json: {
        ...s,
        tools: s.tools.map((c) =>
          c.id === 'music' && missing ? { ...c, state: 'warn', setup: 'music' } : c,
        ),
        jobs: job ? [...s.jobs, { ...base, ...job }] : s.jobs,
      },
    });
  });
  await page.route(/\/chats\/[0-9a-f-]{36}$/, async (route) => {
    const r = await route.fetch();
    const v = (await r.json()) as ChatView;
    const part = { t: 'setup', n: v.count, at: v.at, part: 'music' };
    await route.fulfill({ response: r, json: { ...v, items: [...v.items, part] } });
  });
  const part = page.locator('.chat-part');
  const show = async () => {
    await open(page);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    if (!(await claude(page).isVisible())) await page.locator('#claude-key').click();
    if (await tab(page, 'Chat').isVisible()) await tab(page, 'Chat').click();
    await expect(part).toBeVisible();
    await part.scrollIntoViewIfNeeded();
  };
  await show();
  await expect(part).toContainText('Music and voice is not installed yet.');
  await expect(part.getByRole('status')).toContainText('Downloading numpy');
  await expect(part.getByRole('button', { name: 'Stop' })).toBeVisible();
  await shot(page, 'part-running');
  job = { state: 'failed', text: '', error: 'The packages could not be downloaded.' };
  await page.setViewportSize({ width: 390, height: 800 });
  await show();
  await expect(part.getByRole('alert')).toContainText('could not be downloaded');
  const again = part.getByRole('button', { name: 'Try again: Music and voice' });
  expect((await again.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, 'part-failed');
  job = null;
  missing = false;
  await show();
  await expect(part).toContainText('Music and voice is installed.');
  await expect(part.getByRole('button')).toHaveCount(0);
});

test('asks before Claude reads the files of the flight', async ({ page }) => {
  await open(page);
  await tab(page, 'Earlier').click();
  await page.getByRole('button', { name: 'Start a new conversation' }).click();
  await page.getByLabel('Tell Claude what to change').fill('What do the logs say?');
  await page.getByLabel('Tell Claude what to change').press('Control+Enter');
  const card = page.getByRole('region', { name: 'Claude asks you' });
  await expect(card).toContainText('Claude wants to read a file of this flight');
  await expect(card).toContainText('edl.json');
  await expect(claude(page).getByRole('status').first()).toHaveText('Claude asks you something');
  await expect(page.getByRole('button', { name: 'Claude asks you something' })).toBeVisible();
  await shot(page, 'asks');
  await card.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(card).toContainText('touchdown');
  await expect(claude(page).getByText('You allowed it: edl.json')).toBeVisible();

  // It waits on a phone too, also after the page was opened anew.
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await page.locator('#claude-key').click();
  if (await tab(page, /^Chat/).isVisible()) await tab(page, /^Chat/).click();
  await expect(card).toContainText('touchdown');
  await card.scrollIntoViewIfNeeded();
  for (const key of await card.getByRole('button').all())
    expect((await key.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, 'asks-phone');
  await card.getByRole('button', { name: 'Refuse' }).click();
  await expect(claude(page).getByText('You refused: touchdown')).toBeVisible();
  await expect(claude(page).getByText(/Grep was not allowed/)).toBeVisible();

  // Off: it isn't asked for any more.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/settings#may');
  await page.getByRole('heading', { name: 'Read the files of the flight' }).click();
  const files = page.getByRole('group', { name: 'Read the files of the flight' });
  await expect(files.getByRole('radio', { name: /^Ask me/ })).toBeChecked();
  await shot(page, 'may');
  await files.getByText('Off', { exact: true }).click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('.foot-bar').getByText('Settings saved')).toBeVisible();
  await page.reload();
  const line = page.locator('.fold > summary').filter({ hasText: 'Read the files of the flight' });
  await expect(line).toContainText('Off');
});

test('proposes changes to the highlight and the Shorts, seen before they are taken', async ({
  page,
}) => {
  await open(page, '/shorts');
  if (!(await claude(page).isVisible())) await page.locator('#claude-key').click();
  await tab(page, 'Earlier').click();
  await page.getByRole('button', { name: 'Start a new conversation' }).click();
  await page.getByLabel('Tell Claude what to change').fill('Change the highlight and one Short');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const proposal = page.getByRole('region', { name: 'Claude’s proposal' });
  await expect(proposal.getByRole('heading', { name: 'The highlight' })).toBeVisible();
  await expect(proposal.getByRole('heading', { name: /^Short “/ })).toBeVisible();
  await expect(proposal.getByRole('checkbox')).toHaveCount(4);

  // A Short: its shots as they are, and with the changes.
  const strip = page.getByRole('list', { name: /^The shots of/ });
  await expect(strip.getByRole('listitem')).toHaveCount(3);
  await proposal.getByRole('button', { name: /^Show: Add / }).click();
  const which = page.getByRole('group', { name: 'Which Shorts are shown' });
  await expect(which.getByRole('button', { name: 'After' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(strip.getByRole('listitem')).toHaveCount(4);
  await expect(strip.getByText(', changed by Claude')).toHaveCount(2);
  await page.waitForTimeout(500);
  await shot(page, '10-short-after');
  await which.getByRole('button', { name: 'Before' }).click();
  await expect(strip.getByRole('listitem')).toHaveCount(3);
  await shot(page, '10b-short-before');

  // The highlight, on its own part of the page. What is taken out is seen as it was.
  await proposal.getByRole('button', { name: /^Show: Remove / }).click();
  const clips = page.getByRole('list', { name: 'Clips of the highlight' });
  await expect(clips.getByRole('listitem')).toHaveCount(4);
  await expect(clips.locator('[aria-current=true]')).toContainText('Clip 2');
  await proposal.getByRole('button', { name: /^Show: .*Only one runway/ }).click();
  await expect(clips.getByRole('listitem')).toHaveCount(3);
  await expect(clips.locator('[aria-current=true]')).toContainText('Only one runway');
  await page.waitForTimeout(500);
  // A video is made of the highlight as it is, so its key is not beside the other one.
  await expect(page.getByRole('button', { name: /^Make the video/ })).toHaveCount(0);
  await shot(page, '11-highlight-after');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(500);
  await shot(page, '11b-highlight-phone');
  for (const part of ['Shorts', 'Highlight']) {
    await page.getByRole('tab', { name: part }).click();
    await page.waitForTimeout(300);
    await shot(page, `12-phone-${part}`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Only what is ticked is made.
  await proposal.getByRole('checkbox', { name: /^Remove / }).uncheck();
  await proposal.getByRole('button', { name: 'Accept 3 changes' }).click();
  await expect(proposal).toBeHidden();
  await expect(clips.getByRole('listitem')).toHaveCount(4);
  await expect(clips.getByText('Only one runway')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Which highlight plays' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Shorts' }).click();
  await expect(page.getByText('4 shots')).toBeVisible();
});
