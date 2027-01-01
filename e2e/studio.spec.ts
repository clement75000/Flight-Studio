import { appendFileSync, globSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { data, door } from './data.ts';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });
/** A second of a quiet tone. */
const wav = () => {
  const rate = 8000;
  const b = Buffer.alloc(44 + 2 * rate);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + 2 * rate, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(2 * rate, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(2 * rate, 40);
  for (let i = 0; i < rate; i++) b.writeInt16LE(Math.round(3000 * Math.sin(i / 3)), 44 + 2 * i);
  return b;
};
const enter = async (page: Page) => {
  await page.goto(door());
};

/** Pictures of what only this flight shows, yellow and red, in the other themes. */
const inThemes = async (page: Page, name: string) => {
  for (const theme of ['night', 'light', 'contrast', 'suite']) {
    await page.evaluate((t) => (document.documentElement.dataset['theme'] = t), theme);
    if (theme !== 'suite') await shot(page, `${name}-${theme}`);
  }
};

/** A phone at home comes over plain HTTP, where a browser offers no wake lock. Notes which film is played. */
const asOverHttp = () => {
  Reflect.deleteProperty(Navigator.prototype, 'wakeLock');

  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function () {
    Object.assign(globalThis, { film: this });
    return play.call(this);
  };
};
const filmRuns = () => {
  const { film } = globalThis as { film?: HTMLVideoElement };
  return Boolean(film?.src.endsWith('/awake.mp4') && !film.paused && film.currentTime > 0);
};

/**
 * Drags a picture with the mouse, and looks at what the browser takes along: the file itself, by its name.
 * That it arrives in another window can't be seen here: Playwright's drag never leaves the page.
 */
async function dragsAsFile(picture: Locator, name: string) {
  const page = picture.page();
  await picture.scrollIntoViewIfNeeded();
  const file = page.evaluate(
    () =>
      new Promise<{ name: string; type: string; bytes: number[] } | null>((done) => {
        addEventListener(
          'dragstart',
          (e) => {
            const f = e.dataTransfer?.files[0];
            if (!f) done(null);
            else
              void f.arrayBuffer().then((b) => {
                done({ name: f.name, type: f.type, bytes: [...new Uint8Array(b)] });
              });
          },
          { once: true },
        );
      }),
  );
  await picture.hover();
  await page.mouse.down();
  const box = await picture.boundingBox();
  if (!box) throw new Error('not there');
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 5 });
  const got = await file;
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const src = await picture.evaluate((i) => (i as HTMLImageElement).src);
  const whole = await (await page.request.get(src)).body();
  expect(got).toMatchObject({ name, type: 'image/jpeg' });
  expect(Buffer.from(got?.bytes ?? []).equals(whole)).toBe(true);
}

/** Turns the remote on, and pairs a phone with the code it shows. */
async function openPhone(page: Page): Promise<[Page, string]> {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Remote access' }).click();
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByRole('button', { name: 'Show a code' }).click();
  const code = (await page.locator('strong.code').textContent()) ?? '';
  await shot(page, '03c-remote');
  const context = await page
    .context()
    .browser()
    ?.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
  if (!context) throw new Error('no browser');
  await context.addInitScript(asOverHttp);
  const phone = await context.newPage();
  await phone.goto(`http://127.0.0.2:${process.env['E2E_PORT'] ?? 4491}/`);
  await phone.getByLabel('6-digit code').fill(code);
  await phone.getByRole('button', { name: 'Pair' }).click();
  // The whole app, but for what belongs to the PC. The phone has a theme of its own.
  await phone.getByRole('link', { name: 'Settings' }).click();
  await phone.getByRole('tab', { name: 'The PC' }).click();
  await expect(phone.getByRole('heading', { name: 'On the PC' })).toBeVisible();
  await phone.getByRole('tab', { name: 'Folders' }).click();
  await expect(phone.getByLabel('Flights folder')).toBeDisabled();
  await expect(phone.getByRole('tab', { name: 'Remote access' })).toHaveCount(0);
  await phone.getByRole('tab', { name: 'Appearance' }).click();
  await phone.getByRole('radio', { name: /^Night/ }).check();
  await expect(phone.locator('html')).toHaveAttribute('data-theme', 'night');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'suite');
  await phone.screenshot({ path: 'test-results/shots/04a-phone-theme.png', fullPage: true });
  await phone.getByRole('link', { name: 'Record', exact: true }).click();
  await expect(phone.getByRole('button', { name: 'Start recording' })).toBeVisible();
  return [phone, code];
}

test('from the first start to the publish kit', async ({ page }) => {
  // The whole way through the app, one step after the other.
  test.setTimeout(200_000);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await enter(page);
  await expect(
    page.getByRole('heading', { name: 'Where should your flights be kept?' }),
  ).toBeVisible();
  await shot(page, '01-setup');
  await page.getByLabel('Flights folder').fill(join(data, 'flights'));
  await page.getByRole('button', { name: 'Use this folder' }).click();
  await expect(
    page.getByRole('heading', { name: 'Land, and a first cut is waiting' }),
  ).toBeVisible();
  await shot(page, '02-empty');

  await page.getByRole('link', { name: 'Record a flight' }).click();
  await page.getByLabel('Name of the flight').fill('Lisbon to Madeira');
  await page.getByRole('button', { name: 'Test for 10 seconds' }).click();
  await expect(page.getByText('The test is good')).toBeVisible();
  await shot(page, '03-record');
  // Claude plans the shots, and the phone gets its page.
  await page.getByLabel('What is this film about?').fill('A quiet evening flight');
  await page.getByLabel('Format (optional)').selectOption('Scenic hop');
  await page.getByRole('button', { name: 'Plan the shots with Claude' }).click();
  await expect(page.getByText('It shows where the flight begins.')).toBeVisible();
  await shot(page, '03b-plan');
  const [phone, code] = await openPhone(page);
  await page.goto('/record');
  await page.getByLabel('Name of the flight').fill('Lisbon to Madeira');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByRole('button', { name: 'Mark this moment' }).click();
  await expect(page.getByRole('button', { name: 'Mark this moment, 1 marked' })).toBeVisible();
  // The offer is played from the phone, and given back on the PC.
  await phone.getByRole('button', { name: 'Play this shot' }).click();
  await expect(page.getByText('Your view comes back in')).toBeVisible();
  await phone.screenshot({ path: 'test-results/shots/04b-phone.png', fullPage: true });
  // Its screen stays on, over plain HTTP too.
  await expect.poll(() => phone.evaluate(filmRuns)).toBe(true);
  await page.getByRole('button', { name: 'Give the view back' }).click();
  await expect(page.getByText('Your view comes back in')).toBeHidden();
  await page.getByRole('button', { name: 'Auto', exact: true }).click();
  await expect(phone.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(code).toMatch(/^\d{6}$/);
  for (const [width, height] of [
    [360, 740],
    [800, 375],
    [820, 1180],
  ] as const) {
    await phone.setViewportSize({ width, height });
    expect(
      await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    // Whatever the screen, the view can be given back without scrolling.
    await phone.evaluate(() => {
      scrollTo(0, 0);
    });
    await expect(
      phone.getByRole('button', { name: /Leave me the view|Give the view back/ }),
    ).toBeInViewport({ ratio: 1 });
    await phone.screenshot({ path: `test-results/shots/04c-remote-${width}.png` });
  }
  // A phone that lost the PC says so, and keeps its keys on screen.
  const lost = phone.getByRole('button', { name: 'Connections: Reconnecting' });
  await phone.route('**/api/events', (r) => r.abort());
  await phone.reload();
  await expect(lost).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Mark this moment' })).toBeVisible();
  await phone.screenshot({ path: 'test-results/shots/04d-phone-lost.png' });
  await phone.unroute('**/api/events');
  await expect(lost).toBeHidden();
  await page.waitForTimeout(6000);
  await shot(page, '04-live');
  await inThemes(page, '04-live');
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await page.getByRole('button', { name: 'Yes, stop now' }).click();
  await page.getByRole('link', { name: 'Open the flight' }).click();

  // The footage is really encoded here, which a busy build machine does slowly.
  // Nobody asks for the cut: it is there, and the critic's changes wait.
  await expect(page.getByRole('link', { name: 'Open the cut' })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('button', { name: /You marked this|Marked/ }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, '05-log');
  // A moment plays when it is chosen, and stays the one on show.
  const gear = page.getByRole('button', { name: /Gear up/ });
  // Slowly, or a busy machine looks when the next moment is on show already.
  await page.getByLabel('The footage').evaluate((e) => {
    (e as HTMLVideoElement).playbackRate = 0.1;
  });
  await gear.click();
  await expect(gear).toHaveAttribute('aria-current', 'true');
  expect(
    await page.getByLabel('The footage').evaluate((e) => (e as HTMLVideoElement).currentTime),
  ).toBeGreaterThan(2);
  // A name that is not saved says so, and is not lost.
  const name = page.getByLabel('Name of the flight');
  const refuse = (r: Route) => (r.request().method() === 'PATCH' ? r.abort() : r.fallback());
  await page.route('**/api/flights/*', refuse);
  await name.fill('Lisbon to Madeira, take one');
  await name.press('Enter');
  await expect(page.getByText('The new name is not saved')).toBeVisible();
  await expect(name).toHaveValue('Lisbon to Madeira, take one');
  await page.getByRole('button', { name: 'Keep the old name' }).click();
  await expect(name).toHaveValue('Lisbon to Madeira');
  await page.unroute('**/api/flights/*', refuse);
  errors.length = 0; // The browser reports the request that was cut off.
  await page.getByRole('link', { name: 'Open the cut' }).click();
  const clips = page.getByLabel('Timeline').getByRole('listitem');
  await expect(clips).toHaveCount(5);

  // The critic came by itself. Its change is watched in the film before anything is taken.
  const proposal = page.getByRole('region', { name: 'Claude’s proposal' });
  await expect(proposal.getByText('The climb is seen from one angle only.')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('The ending is quiet.')).toBeAttached();
  await proposal.getByRole('button', { name: /^Show: / }).click();
  const after = page.getByRole('button', { name: 'After', exact: true });
  await expect(after).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.card')).toContainText('Up through the haze');
  await expect(
    page.getByRole('button', { name: /Up through the haze.*changed by Claude/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split' })).toBeHidden();
  // The picture keeps its size with the panel open, and the whole room is in sight.
  const picture = await page.locator('.frame').boundingBox();
  expect(picture?.height).toBeGreaterThanOrEqual(390);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
  ).toBeLessThanOrEqual(0);
  await shot(page, '05b-critic');
  await page.getByRole('button', { name: 'Before', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Rotation/ })).toBeVisible();
  await proposal.getByRole('button', { name: 'Accept this change' }).click();
  await expect(proposal).toBeHidden();
  await expect(page.getByRole('button', { name: /^Up through the haze/ })).toBeVisible();
  // Taken in one step, so it is undone in one.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /^Rotation/ })).toBeVisible();

  // Editing by hand, and taking it back.
  // Every clip is in the list by its name, however narrow it is in the timeline.
  const list = page.getByRole('group', { name: 'All clips' });
  await expect(list.getByRole('button')).toHaveCount(5);
  const rotation = list.getByRole('button', { name: /^Go to Rotation/ });
  await rotation.click();
  await expect(rotation).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^Rotation/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('tab', { name: 'Edit clip' }).click();
  await expect(page.getByText('The first big moment of the flight.')).toBeVisible();
  // Too near its start to be split: that is said, and nothing changes.
  await page.keyboard.press('s');
  await expect(page.getByText('Go at least a second into the clip')).toBeVisible();
  await expect(clips).toHaveCount(5);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('s');
  await expect(clips).toHaveCount(6);
  await page.keyboard.press('Control+z');
  await expect(clips).toHaveCount(5);
  // Dragged to another place, and taken back.
  const from = (await page.getByRole('button', { name: /^Rotation/ }).boundingBox())!;
  const to = (await clips.nth(1).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 40);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText('Now clip 1 of 3.')).toBeVisible();
  await expect(clips.nth(1).getByRole('button')).toHaveAccessibleName(/^Rotation/);
  await page.keyboard.press('Control+z');
  await expect(clips.nth(1).getByRole('button')).not.toHaveAccessibleName(/^Rotation/);
  // The keys are listed where they are used.
  await page.keyboard.press('?');
  await expect(page.getByRole('region', { name: 'Shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Shortcuts' })).toBeHidden();
  // Hidden, the timeline leaves its height to the picture, also when the page is opened again.
  await page.setViewportSize({ width: 1280, height: 720 });
  const preview = page.getByRole('group', { name: /^Preview of/ });
  const small = (await preview.boundingBox())!.height;
  await page.getByRole('button', { name: 'Hide timeline' }).click();
  await expect(page.getByLabel('Place in the film')).toBeHidden();
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeGreaterThan(small + 30);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show timeline' })).toBeVisible();
  await expect(page.getByLabel('Place in the film')).toBeHidden();
  await shot(page, '06a-no-timeline');
  await page.getByRole('button', { name: 'Show timeline' }).click();
  await expect(page.getByLabel('Place in the film')).toBeVisible();
  await page.getByRole('button', { name: /^Rotation/ }).click();
  await page.getByRole('button', { name: 'Footage to: one second earlier' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await shot(page, '06-cut');
  // The user chooses what stands for the flight.
  await page.getByRole('button', { name: 'Use this picture on Flights' }).click();
  await expect(page.getByText('This picture now stands for the flight')).toBeVisible();
  await page.getByRole('button', { name: 'Hide the clips' }).click();
  await expect(page.getByText('The first big moment of the flight.')).toBeHidden();
  await page.getByRole('button', { name: 'Edit clip' }).click();
  await expect(page.getByText('The first big moment of the flight.')).toBeVisible();

  // It plays across clips. Space plays the clip just chosen.
  await page.getByRole('button', { name: /^Opening/ }).click();
  await page.keyboard.press(' ');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.waitForTimeout(3000);
  const at = Number(await page.getByLabel('Place in the film').inputValue());
  expect(at).toBeGreaterThan(1.7);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // The film opens on several shots and a map, and closes on a page: chosen with the first cut, shown before a render.
  // The mock flight never lands, so it has no route until its recording says so.
  const log = globSync(join(data, 'flights/*/logs/*.telemetry.jsonl'))[0]!;
  const last = JSON.parse(readFileSync(log, 'utf8').trimEnd().split('\n').at(-1)!) as object;
  appendFileSync(log, `${JSON.stringify({ ...last, lat: 38.8, lon: -9.1, onGround: true })}\n`);
  await page.getByRole('button', { name: /^Opening/ }).click();
  await page.getByRole('button', { name: 'Add an opening and an end screen' }).click();
  const shots = page.getByRole('list', { name: 'Shots of the opening' }).getByRole('listitem');
  await expect(shots).toHaveCount(2);
  await expect(page.locator('.frame .strip')).toBeHidden();
  await page.getByRole('button', { name: 'Show shot 2' }).click();
  await shot(page, '06b-opening');
  await page.getByLabel('Place in the film').fill('9');
  await expect(page.locator('.frame .title-page')).toBeVisible();
  await shot(page, '06c-map');
  // Other words: the map is drawn again by itself.
  const map = page.locator('.frame .title-page img');
  const old = (await map.getAttribute('src'))!;
  await page.getByLabel('Line under it').fill('World tour');
  await page.getByLabel('Line under it').press('Enter');
  await expect(map).toBeHidden();
  await shot(page, '06c-map-old');
  await expect(map).toBeVisible();
  expect(await map.getAttribute('src')).not.toBe(old);
  await page.getByRole('button', { name: 'Remove shot 1' }).click();
  await expect(shots).toHaveCount(1);
  await page.getByRole('button', { name: 'Use one plain shot' }).click();
  await expect(
    page.getByRole('button', { name: 'Add an opening and an end screen' }),
  ).toBeVisible();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(shots).toHaveCount(2);
  await page.getByRole('button', { name: /^Rotation/ }).click();
  await expect(page.locator('.frame .strip')).toBeVisible();
  await expect(page.locator('.frame .strip i')).toHaveCount(3);
  for (const bar of await page.locator('.frame .strip i').all()) await expect(bar).toBeVisible();
  await shot(page, '06d-strip');
  await page.getByRole('button', { name: /^Ending/ }).click();
  await shot(page, '06e-end');

  // A note, as a new conversation. The answer changes nothing until it is accepted, one change at a time.
  await page.getByRole('button', { name: 'Earlier', exact: true }).click();
  await page.getByRole('button', { name: 'Start a new conversation' }).click();
  await page.getByLabel('Tell Claude what to change').fill('Shorter taxi');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(proposal).toBeVisible();
  await expect(page.getByRole('button', { name: /^Over the water/ })).toBeVisible();
  // Its keys are in sight without scrolling anything.
  await expect(proposal.getByRole('button', { name: /^Accept/ })).toBeInViewport({ ratio: 1 });
  await expect(proposal.getByRole('button', { name: 'Reject all' })).toBeInViewport({ ratio: 1 });
  await after.click();
  await shot(page, '07-proposal');
  await inThemes(page, '07-proposal');
  await proposal.getByRole('checkbox').first().uncheck();
  await proposal.getByRole('button', { name: 'Accept this change' }).click();
  await expect(page.getByRole('button', { name: /^One chance to land/ })).toBeVisible();
  await expect(proposal).toBeHidden();

  // Three choices are enough to learn a house style from, which is taken or not.
  await page.getByRole('button', { name: 'Suggest a house style' }).click();
  const style = page.getByRole('region', { name: 'Your house style' });
  await expect(style.getByRole('textbox')).toHaveValue(/Keep the taxi short/);
  await shot(page, '07b-style');
  await style.getByRole('button', { name: 'Use this style' }).click();
  await expect(style).toBeHidden();
  await page.getByRole('button', { name: 'Ask a critic' }).click();
  await expect(proposal.getByText('The climb is seen from one angle only.')).toBeVisible();
  await proposal.getByRole('button', { name: 'Reject all' }).click();
  await expect(page.getByRole('button', { name: 'Ask for this' })).toBeVisible();

  // Raw footage, added to the film.
  await page.getByRole('button', { name: 'Whole flight' }).click();
  // The picture may be at that second already, and then nothing would change.
  await page.getByLabel('Look through the whole flight').fill('0');
  await page.getByLabel('Look through the whole flight').fill('1');
  await shot(page, '08a-whole-flight');
  await page.getByRole('button', { name: 'Add this clip' }).click();
  await expect(clips).toHaveCount(6);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(clips).toHaveCount(6);
  await shot(page, '08-critic');

  await page.getByRole('link', { name: 'Publish' }).click();
  await expect(page.getByRole('heading', { name: 'Render the film to see it here' })).toBeVisible();
  await shot(page, '09-publish-to-render');
  await page.getByRole('button', { name: 'Render the film' }).click();
  await expect(page.getByText('This is your latest cut.')).toBeVisible();

  // Music: Claude says what to look for, the user brings a file or picks one, and only the sound is made again.
  await page.getByRole('link', { name: 'Sound', exact: true }).click();
  await page.getByRole('button', { name: 'Ask Claude', exact: true }).click();
  await expect(page.getByText('Something light and acoustic.')).toBeVisible();
  await expect(page.getByLabel('Search for')).toHaveValue('calm acoustic guitar');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const found = page.getByRole('checkbox', { name: /^Slow river/ });
  await expect(found).toBeVisible();
  await page.getByRole('heading', { name: 'Music made for this film' }).click();
  await expect(page.getByRole('button', { name: 'Compose samples' })).toBeEnabled();
  await page.getByRole('button', { name: 'Compose samples' }).click();
  await expect(page.getByRole('checkbox', { name: /^Guitar and cello/ })).toBeVisible();
  await page.getByLabel('Music files').setInputFiles({
    name: 'My song.wav',
    mimeType: 'audio/wav',
    buffer: wav(),
  });
  const mine = page.getByRole('checkbox', { name: /^My song/ });
  await expect(mine).toBeDisabled();
  await page.getByRole('radio', { name: /^Free, with a credit/ }).check();
  const use = page.getByRole('button', { name: 'Use this music' });
  await expect(use).toBeDisabled();
  await page.getByLabel('The credit it asks for').fill('My song by Ana Lima');
  await shot(page, '08b-music-credit');
  await use.click();
  await expect(mine).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Under the flight/ })).toBeChecked();
  const plays = page
    .getByRole('list', { name: 'How the music follows the flight' })
    .getByRole('listitem');
  await expect(plays).toHaveCount(1);
  // More of them: one answer for all, and nobody is asked where they play.
  await page.getByLabel('Music files').setInputFiles(
    ['Second song.wav', 'Third song.wav'].map((name) => ({
      ...{ name, mimeType: 'audio/wav', buffer: wav() },
    })),
  );
  await expect(page.getByText('Where are these 2 files from?')).toBeVisible();
  await page
    .getByRole('radio', { name: /^I made it/ })
    .first()
    .check();
  await shot(page, '08b-music-several');
  await page.getByRole('button', { name: 'Use these files' }).click();
  await expect(plays).toHaveCount(2);
  await expect(page.getByText('Not in the film: Two pieces tell this story.')).toBeVisible();
  await expect(page.getByText('The film does not have your last changes yet.')).toBeVisible();
  await shot(page, '08c-music');
  await inThemes(page, '08c-music');
  // A file added by mistake can go again. The chosen one stays.
  await page
    .getByLabel('Music files')
    .setInputFiles({ name: 'Wrong song.wav', mimeType: 'audio/wav', buffer: wav() });
  const wrong = page.getByRole('checkbox', { name: /^Wrong song/ });
  await expect(wrong).toBeVisible();
  await page.getByRole('button', { name: 'Remove Wrong song' }).click();
  await expect(wrong).toHaveCount(0);
  await expect(mine).toBeChecked();

  // Effects: Claude says what is missing, the user brings the file and says whose it is.
  await page.getByRole('tab', { name: 'Effects' }).click();
  await page.getByRole('button', { name: 'Ask Claude', exact: true }).click();
  const waves = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Waves' }) });
  await expect(waves.getByText('ocean waves')).toBeVisible();
  await shot(page, '08b-effects');
  await page
    .getByLabel('Sound files')
    .setInputFiles({ name: 'surf.wav', mimeType: 'audio/wav', buffer: wav() });
  const surf = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'surf.wav' }) });
  await expect(surf.getByText('Not in the film yet')).toBeVisible();
  await surf.getByText('I made it').click();
  await surf.getByRole('button', { name: 'Use this sound' }).click();
  // Nobody is asked where it plays: Claude places it, and the idea it answers is done.
  const playing = page
    .getByRole('list', { name: 'In the film', exact: true })
    .getByRole('heading', { name: 'Waves' });
  await expect(playing).toBeVisible();
  await expect(waves.getByText(/^Quietly, under: .* \(0:\d\d/)).toBeVisible();
  // It is listened to from its row, though its player is folded away.
  await waves.getByRole('button', { name: 'Listen to Waves' }).click();
  await expect
    .poll(() => waves.locator('audio').evaluate((a: HTMLAudioElement) => a.played.length))
    .toBeGreaterThan(0);
  await expect(waves.getByText('ocean waves')).toHaveCount(0);
  await waves.getByLabel('How loud').selectOption('Louder');
  await inThemes(page, '08c-effects-chosen');
  await page
    .getByLabel('Sound files')
    .setInputFiles({ name: 'wrong.wav', mimeType: 'audio/wav', buffer: wav() });
  const added = page.getByRole('heading', { name: 'wrong.wav' });
  await expect(added).toBeVisible();
  await shot(page, '08c-effects-added');
  await page.getByRole('button', { name: 'Remove the file wrong.wav' }).click();
  await expect(added).toHaveCount(0);
  await expect(playing).toBeVisible();
  // A sound can be changed from the conversation too, and only once that is accepted.
  await page.getByRole('button', { name: /^Chat/ }).click();
  await page.locator('#claude-say').fill('The radio covers the captain');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const sounds = page.getByRole('region', { name: 'Claude’s proposal' });
  await expect(sounds.getByText(/^Sound “Waves”: play quietly 1 s in /)).toBeVisible();
  await shot(page, '08c-sound-proposal');
  await sounds.getByRole('button', { name: 'Accept this change' }).click();
  await expect(sounds).toBeHidden();
  // Narration: Claude writes, the user changes, and only their button gives it a voice.
  await page.getByRole('tab', { name: 'Narration' }).click();
  await page.getByRole('button', { name: 'Write a script' }).click();
  const first = page.getByLabel(/^Line 1/);
  await expect(first).toHaveValue('Lisbon, early.');
  await first.fill('Lisbon, just after sunrise.');
  await first.blur();
  await expect(page.getByText('No voice yet')).toHaveCount(2);
  await page.getByRole('button', { name: 'Make the voice' }).click();
  await expect(page.getByLabel('Listen to line 2')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Use the narration in the film' })).toBeChecked();
  await page.getByRole('checkbox', { name: /^Show the narration’s words/ }).check();
  await shot(page, '08d-narration');
  await page.getByRole('button', { name: 'Write another script' }).click();
  await expect(page.getByRole('region', { name: 'Claude’s new script' })).toBeVisible();
  await expect(first).toHaveValue('Lisbon, just after sunrise.');
  await inThemes(page, '08e-narration-offer');
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await page.getByRole('button', { name: 'Render again' }).click();
  await expect(page.getByText('The film is up to date with your choices.')).toBeVisible();
  // Shorts: Claude's ideas, framed on the aircraft, that the user changes and makes.
  await page.getByRole('link', { name: 'Shorts' }).click();
  await page.getByRole('button', { name: 'Ask Claude', exact: true }).click();
  // One is open at a time, the first to begin with, beside the list of all.
  const short = page.getByRole('article');
  await expect(short).toHaveAccessibleName('Why is this approach so low?');
  await expect(short.getByText('Not made yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make 3 videos' })).toBeEnabled();
  await expect(short.getByRole('tab', { name: '3 shots' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await short.getByRole('button', { name: /^Shot 2/ }).click();
  await expect(short.getByText('Look through shot 2')).toBeVisible();
  await short.getByRole('button', { name: /^Shot 1/ }).click();
  const right = short.getByLabel('Right end of the aircraft, shot 1');
  await expect(right).toHaveValue('1100');
  await right.focus();
  await page.keyboard.press('ArrowRight');
  await expect(right).toHaveValue('1110');
  const title = short.getByLabel('Title on the picture').first();
  await title.fill('How low is this really?');
  await title.blur();
  await expect(short.getByText(/Its title is too long/)).toBeVisible();
  await title.fill('How low?');
  await title.blur();
  await expect(short.getByRole('alert')).toHaveCount(0);
  await page.waitForTimeout(500);
  await inThemes(page, '08f-shorts');
  await short.getByRole('button', { name: /^Make the video/ }).click();
  await expect(short.getByText('The video is up to date')).toBeVisible();
  // The video plays once it is made, until a shot is asked for.
  const shortVideo = short.getByLabel('The Short Why is this approach so low?');
  await expect(shortVideo).toBeVisible();
  await short.getByRole('button', { name: /^Shot 2/ }).click();
  await expect(shortVideo).toHaveCount(0);
  await short.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(shortVideo).toBeVisible();
  // In a low window the fields go by; the list and the picture stay in sight beside them, under the tabs.
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
  const tabs = await page.getByRole('tablist', { name: 'What to make' }).boundingBox();
  const under = (tabs?.y ?? 0) + (tabs?.height ?? 0);
  for (const stays of ['.pick-column', '.short-see'])
    expect((await page.locator(stays).boundingBox())?.y).toBeGreaterThanOrEqual(under);
  await page.screenshot({ path: 'test-results/shots/08g-short-scrolled.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await short.getByRole('tab', { name: 'Words to post it with' }).click();
  await shot(page, '08g-short-made');
  const third = page
    .getByRole('list', { name: 'Shorts' })
    .getByRole('button', { name: /^The runway at the edge/ });
  await third.click();
  await expect(short).toHaveAccessibleName('The runway at the edge');
  await short.getByRole('button', { name: /^Delete/ }).click();
  await short.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(third).toHaveCount(0);
  // The highlight: a cut of its own, played before it is made.
  await page.getByRole('tab', { name: 'Highlight' }).click();
  await page.getByRole('button', { name: 'Ask Claude', exact: true }).click();
  const best = page.getByRole('list', { name: 'Clips of the highlight' });
  await expect(best.getByRole('listitem')).toHaveCount(5);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  // Pressing a clip shows it in the picture, which stays in sight, and opens its fields.
  const lastClip = best.getByRole('button', { name: /^Clip 3/ });
  await lastClip.click();
  await expect(lastClip).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.highlight-screen')).toBeInViewport();
  await best.getByRole('button', { name: 'Leave out clip 3' }).click();
  await expect(best.getByRole('listitem')).toHaveCount(4);
  await inThemes(page, '08h-highlight');
  await page.getByRole('button', { name: 'Make the video', exact: true }).click();
  await expect(page.getByText('The video is up to date')).toBeVisible();
  // One player: the video that was made, and the preview by the switch, a clip or a change.
  const which = page.getByRole('group', { name: 'What plays' });
  const made = page.getByLabel('The highlight', { exact: true });
  await expect(made).toBeVisible();
  await expect
    .poll(() => made.evaluate((e) => (e as HTMLVideoElement).readyState))
    .toBeGreaterThan(0);
  await expect(page.locator('.highlight-screen:visible')).toHaveCount(1);
  await shot(page, '08i-highlight-made');
  await which.getByRole('button', { name: 'Preview' }).click();
  await expect(made).toHaveCount(0);
  await expect(page.locator('.highlight-screen')).toBeVisible();
  await shot(page, '08j-highlight-preview');
  await which.getByRole('button', { name: 'Finished video' }).click();
  await expect(made).toBeVisible();
  await best.getByRole('button', { name: /^Clip 2/ }).click();
  await expect(made).toHaveCount(0);
  await best.getByLabel('Title on the picture').fill('Over the bay');
  await best.getByLabel('Title on the picture').press('Tab');
  await expect(page.getByText('Something changed since the video was made')).toBeVisible();
  await expect(which).toHaveCount(0);
  await shot(page, '08k-highlight-changed');
  await page.getByRole('link', { name: 'Publish' }).click();
  await expect(page.getByText('This is your latest cut.')).toBeVisible();
  await page.getByRole('button', { name: 'Make the publish kit' }).click();
  // Claude's thumbnail is chosen until the user takes another, and what it says beside the texts is there.
  const tab = (name: string) => page.getByRole('tab', { name });
  await tab('Thumbnail').click();
  await expect(page.getByRole('radio', { name: /^Thumbnail 2/ })).toBeChecked();
  await tab('Before you post').click();
  await page.getByText('Claude’s notes for posting').click();
  await expect(page.getByText('Altered or synthetic content: yes')).toBeVisible();
  // What only the user knows goes into the texts, and the choices are kept. Its tab says that it waits.
  await tab('Description and tags').click();
  await expect(page.getByText('Livery by [LIVERY AUTHOR]')).toBeVisible();
  // The Short asks for the link to the full flight as well.
  await expect(tab('Before you post')).toContainText('2 blanks to fill in');
  await page.getByRole('button', { name: '1 blank to fill in' }).click();
  await expect(page.getByLabel('Livery author')).toBeFocused();
  await page.getByLabel('Livery author').fill('Ana Lima');
  await expect(tab('Before you post')).toContainText('1 blank to fill in');
  await tab('Description and tags').click();
  await expect(page.getByText('Livery by Ana Lima')).toBeVisible();
  await tab('Title').click();
  const other = page.getByRole('radio', { name: /^The approach pilots talk about/ });
  await other.check();
  await tab('Thumbnail').click();
  await page.getByRole('img', { name: 'Thumbnail 3' }).click();
  // The open tab is in the address, so it is there again after a reload.
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Thumbnail 3' })).toBeChecked();
  await expect(page.getByRole('img', { name: /^Thumbnail \d/ })).toHaveCount(5);
  await dragsAsFile(page.getByRole('img', { name: 'Thumbnail 1' }), '01.jpg');
  await expect(page.getByRole('radio', { name: 'Thumbnail 3' })).toBeChecked();
  await dragsAsFile(page.getByRole('img', { name: 'Thumbnail to post' }), '03.jpg');
  const wide = await page.getByRole('img', { name: 'Thumbnail 1' }).boundingBox();
  await shot(page, '09-publish-thumbnail');
  await tab('Description and tags').click();
  await expect(page.getByText('Livery by Ana Lima')).toBeVisible();
  await tab('Title').click();
  await expect(other).toBeChecked();
  // What is taken has a tick, until it changes.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy the title' }).click();
  const toPost = page.getByRole('list', { name: 'What to post' });
  const taken = toPost.getByRole('img', { name: 'Taken' });
  await expect(taken).toHaveCount(1);
  // The list has the words themselves, and each leads to where it is chosen.
  await expect(toPost.getByRole('button', { name: /^Title/ })).toContainText(
    'The approach pilots talk about',
  );
  await expect(toPost.getByRole('button', { name: /^Description/ })).toContainText(
    'From Lisbon to Madeira, in real time.',
  );
  await toPost.getByRole('button', { name: /^Tags/ }).click();
  await expect(tab('Description and tags')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Description and tags')).toBeFocused();
  await toPost.getByRole('button', { name: /^Title/ }).click();
  await expect(tab('Title')).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(500);
  await shot(page, '09-publish');
  // The film, what to post and what to choose are side by side, and the page fits the window on every tab.
  const beside = async (names: readonly string[]) => {
    const tops = [];
    let right = 0;
    for (const at of ['.desk-film', '.desk-post', '.desk-choose']) {
      const b = await page.locator(at).boundingBox();
      if (!b) throw new Error(`no ${at}`);
      expect(b.x, at).toBeGreaterThanOrEqual(right);
      right = b.x + b.width;
      tops.push(b.y);
    }
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
    for (const name of names) {
      await tab(name).click();
      const over = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(over, name).toBeLessThanOrEqual(0);
    }
  };
  await beside(['Thumbnail', 'Description and tags', 'Before you post', 'Title']);
  for (const width of [390, 900]) {
    await page.setViewportSize({ width, height: 900 });
    await shot(page, `09-publish-${width}`);
    // Its words keep their room, and its keys stay together: beside them, or below.
    const words = await page.getByText('For what is spoken, if you want them').boundingBox();
    const folder = await page
      .getByRole('button', { name: 'Show in folder: the subtitles' })
      .boundingBox();
    const save = await page.getByRole('link', { name: 'Download the subtitles' }).boundingBox();
    if (!words || !folder || !save) throw new Error('no subtitles');
    expect(words.width, `at ${width}`).toBeGreaterThanOrEqual(150);
    // On one line, or one over the other.
    expect(save.y === folder.y || save.x === folder.x, `at ${width}`).toBe(true);
    const beside = words.x + words.width <= folder.x;
    expect(beside || words.y + words.height <= folder.y, `at ${width}`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  // The Short that was made has a post of its own. The highlight changed since its video, so it is left out.
  await expect(page.getByText(/^The highlight changed since the video was made/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Shorts' })).toHaveAttribute(
    'href',
    /\/shorts\?part=highlight$/,
  );
  await tab('Short: Why is this approach so low?').click();
  await expect(page.getByLabel('The video', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download the video' })).toBeVisible();
  // What the film lacks is said with the film only.
  await expect(page.getByText(/must be credited/)).toHaveCount(0);
  await expect(page.getByText('For what is spoken, if you want them')).toHaveCount(0);
  await page.waitForTimeout(500);
  await shot(page, '09-publish-short');
  await beside(['Thumbnail', 'Description and tags', 'Title']);
  await page.setViewportSize({ width: 390, height: 900 });
  await shot(page, '09-publish-short-390');
  await tab('Thumbnail').click();
  await shot(page, '09-publish-short-thumbnail-390');
  await page.setViewportSize({ width: 1440, height: 900 });
  // An upright picture takes about as much room as a wide one.
  const tall = await page.getByRole('img', { name: 'Thumbnail 1' }).boundingBox();
  if (!wide || !tall) throw new Error('no thumbnails');
  const room = (tall.width * tall.height) / (wide.width * wide.height);
  expect(room).toBeGreaterThan(0.8);
  expect(room).toBeLessThan(1.25);
  await shot(page, '09-publish-short-thumbnail');
  await tab('YouTube: Lisbon to Madeira in one quiet evening').click();
  await tab('Title').click();
  await page.getByRole('radio', { name: /^Lisbon to Madeira in one/ }).check();
  await expect(taken).toHaveCount(0);
  // The PC has both: the folder, and a copy to download.
  await expect(page.getByRole('button', { name: 'Show in folder: the film' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download the film' })).toBeVisible();
  // The phone downloads what the PC shows in a folder, and copies as over plain http: without the clipboard.
  await phone.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await phone.goto(new URL(new URL(page.url()).pathname, phone.url()).href);
  await expect(phone.getByRole('button', { name: /^Show in folder/ })).toHaveCount(0);
  const publish = join(
    data,
    'flights',
    new URL(page.url()).pathname.split('/')[2] ?? '',
    'publish',
  );
  await phone.getByText('Download the pictures and texts').click();
  for (const [name, file] of [
    ['Download the film', 'videos/lisbon-madeira.mp4'],
    ['Download 05.jpg', 'miniatures/05.jpg'],
    ['Download youtube-lisbon-madeira.md', 'youtube-lisbon-madeira.md'],
  ] as const) {
    const download = phone.waitForEvent('download');
    await phone.getByRole('link', { name }).click();
    const got = await download;
    expect(got.suggestedFilename()).toBe(file.split('/').at(-1));
    expect(statSync(await got.path()).size, name).toBe(statSync(join(publish, file)).size);
  }
  await phone.screenshot({ path: 'test-results/shots/09c-phone-files.png', fullPage: true });
  const copy = phone.getByRole('button', { name: /^Copy / }).first();
  await copy.click();
  await expect(copy).toHaveText('Copied');
  await phone.screenshot({ path: 'test-results/shots/09b-phone-publish.png' });
  // A film that is liked becomes a format, to choose and change from now on.
  await page.goto(new URL(page.url()).pathname.replace(/\/publish$/, ''));
  await page.getByRole('button', { name: 'Keep as a format' }).click();
  await expect(page.getByLabel('What such a film is like')).toHaveValue(/share of the film|clips/);
  await page.getByLabel('Name of the format').fill('Island approach');
  await shot(page, '09c-format');
  await page.getByRole('button', { name: 'Keep the format' }).click();
  await expect(page.getByText('Island approach is kept.')).toBeVisible();
  await page.getByRole('link', { name: 'Flights' }).click();
  await expect(page.getByText('Publish kit ready')).toBeVisible();
  // Its large picture is made now that it is asked for.
  await expect
    .poll(() => page.locator('.hero img').evaluate((e) => (e as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(400);
  await shot(page, '10-flights');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await shot(page, '11-settings');
  // One kind of work may have a model of its own.
  await page.getByText('Choose for each kind of work').click();
  await page.getByLabel('Model for Questions and replies').selectOption('haiku');
  await page.getByLabel('Effort', { exact: false }).first().selectOption('medium');
  await expect(page.getByText('Choose for each kind of work (1 chosen)')).toBeVisible();
  await shot(page, '11-settings-work');
  await tab('Formats').click();
  const kept = page.getByRole('group', { name: 'Island approach' });
  await expect(kept.getByLabel('What such a film is like')).toHaveValue(/The opening takes/);
  await page.getByRole('heading', { name: 'Airline route' }).click();
  await page.getByRole('button', { name: 'Remove Airline route' }).click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('.foot-bar').getByText('Settings saved')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Airline route' })).toHaveCount(0);
  await page.reload();
  await tab('Claude').click();
  await page.getByText('Choose for each kind of work (1 chosen)').click();
  await expect(page.getByLabel('Model for Questions and replies')).toHaveValue('haiku');
  await tab('Formats').click();
  await shot(page, '11-settings-formats');
  await tab('Remote access').click();
  await expect(page.getByRole('heading', { name: 'Remote access' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a wide page has its keys at the edge and no hole in the middle', async ({ page }) => {
  await enter(page);
  const box = async (of: Locator) => {
    const b = await of.boundingBox();
    if (!b) throw new Error('not there');
    return { left: b.x, right: b.x + b.width };
  };
  await page.goto('/record');
  const key = await box(page.getByRole('link', { name: 'Watch the film' }));
  const bar = await box(page.getByRole('region', { name: 'Your last recording' }));
  expect(bar.right - key.right).toBeLessThanOrEqual(20);
  await page.goto('/settings?part=folders');
  const start = await box(page.getByRole('heading', { name: 'Settings', exact: true }));
  const panel = await box(page.locator('#folders'));
  expect(Math.abs(panel.left - start.left)).toBeLessThanOrEqual(1);
});

test('the parts of Settings are tabs, by pointer, keyboard and link', async ({ page }) => {
  await enter(page);
  await page.goto('/settings');
  const tab = (name: string) => page.getByRole('tab', { name });
  await expect(tab('Claude')).toHaveAttribute('aria-selected', 'true');
  // One stop for the Tab key; the arrows go on from there, round the end.
  await tab('Claude').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Formats')).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Formats' })).toBeVisible();
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await page.keyboard.press('End');
  await expect(tab('This computer')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Claude')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Home');
  await expect(tab('Claude')).toHaveAttribute('aria-selected', 'true');

  // It is there after a reload and on the way back.
  await tab('Recording').click();
  await expect(page).toHaveURL(/\?part=recording$/);
  await page.reload();
  await expect(page.getByLabel('Sound device')).toBeVisible();
  await page.getByRole('link', { name: 'Flights' }).click();
  await page.goBack();
  await expect(page.getByLabel('Sound device')).toBeVisible();

  // Links from before the tabs, to a part of the page or to something in it.
  for (const [hash, name, holds] of [
    ['claude', 'Claude', 'Your house style'],
    ['spending', 'Claude', 'Most one request may cost, in dollars'],
    ['folders', 'Folders', 'Flights folder'],
    ['recording', 'Recording', 'Sound device'],
  ] as const) {
    await page.goto('/');
    await page.goto(`/settings#${hash}`);
    await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel(holds)).toBeInViewport();
  }
  for (const [hash, heading] of [
    ['formats', 'Your formats'],
    ['appearance', 'Appearance'],
    ['remote', 'Remote access'],
    ['computer', 'On this computer'],
    ['chartfox', 'ChartFox'],
  ] as const) {
    await page.goto('/');
    await page.goto(`/settings#${hash}`);
    await expect(page.getByRole('heading', { name: heading })).toBeInViewport();
  }

  // The client ID for ChartFox is entered once, and saved without the settings around it.
  const client = page.getByLabel('ChartFox client ID');
  await expect(page.getByText('http://127.0.0.1:4485/chartfox')).toBeVisible();
  await client.fill('two words');
  await client.press('Enter');
  await expect(page.getByRole('alert')).toContainText('not a client ID');
  await shot(page, 'chartfox-asks');
  await client.fill('a-client-id');
  await client.press('Enter');
  await expect(page.getByText('Your client ID is saved on this PC.')).toBeVisible();
  await expect(page.getByText('Settings saved')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect ChartFox' })).toBeVisible();
  await expect(page.getByText('a-client-id')).toHaveCount(0);
  await shot(page, 'chartfox-saved');
  await page.getByRole('button', { name: 'Remove the client ID' }).click();
  await expect(client).toHaveValue('');
  // With a secret, which is never readable on the page.
  const secret = page.getByLabel('ChartFox client secret');
  await expect(secret).toHaveAttribute('type', 'password');
  await client.fill('a-client-id');
  await secret.fill('a-client-secret');
  await secret.press('Enter');
  await expect(page.getByText('Your client ID and secret are saved on this PC.')).toBeVisible();
  await shot(page, 'chartfox-secret-saved');
  await page.getByRole('button', { name: 'Remove the client ID and secret' }).click();
  await expect(client).toHaveValue('');
  await expect(secret).toHaveValue('');

  // What is typed stays on its tab, and can be saved from every tab.
  await page.goto('/settings?part=recording');
  const sound = page.getByLabel('Sound device');
  const was = await sound.inputValue();
  await sound.fill('Headset');
  await tab('Claude').click();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible();
  await tab('Recording').click();
  await expect(sound).toHaveValue('Headset');
  // A field that can't be saved opens its tab.
  await page.getByLabel('Position of the Remote Cockpit window').fill('left');
  await tab('Folders').click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByLabel('Position of the Remote Cockpit window')).toBeFocused();
  await expect(tab('Recording')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Undo the changes' }).click();
  await expect(sound).toHaveValue(was);

  // What is folded says what is chosen in it, and opens by keyboard.
  await tab('Claude').click();
  const each = page.getByLabel('Each Short');
  await expect(each).toHaveValue('3');
  await each.selectOption('4');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('.foot-bar').getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(each).toHaveValue('4');
  await expect(page.getByLabel('The highlight')).toHaveValue('3');
  await each.scrollIntoViewIfNeeded();
  await shot(page, 'settings-thumbnails');
  const web = page.locator('.fold').filter({ hasText: 'Look things up on the web' });
  await expect(web.locator('summary')).toContainText('On');
  await expect(web.getByRole('radio').first()).toBeHidden();
  await web.locator('summary').press('Enter');
  await web.getByRole('radio', { name: /^Ask me/ }).check();
  await expect(web.locator('summary')).toContainText('Ask me');
  await page.getByRole('button', { name: 'Undo the changes' }).click();
  // A format that lacks its words can't be saved: folded away and on another tab, it is shown again.
  await tab('Formats').click();
  await page.getByRole('button', { name: 'Add a format' }).click();
  const format = page.getByRole('group', { name: /^Format \d/ });
  await expect(format.getByLabel('Name')).toBeVisible();
  await format.locator('summary').click();
  await expect(format.getByLabel('Name')).toBeHidden();
  await tab('Claude').click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(tab('Formats')).toHaveAttribute('aria-selected', 'true');
  await expect(format.getByLabel('Name')).toBeFocused();
  await page.getByRole('button', { name: 'Undo the changes' }).click();
});

for (const [name, width, height] of [
  ['phone', 360, 740],
  ['phone-wide', 800, 375],
  ['tablet', 820, 1180],
  ['wide', 2560, 1080],
] as const)
  test(`fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await enter(page);
    const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
    const flight = link?.replace(/\/publish$/, '') ?? '';
    for (const path of [
      '/',
      '/?view=progress',
      '/record',
      '/settings',
      '/settings?part=formats',
      '/settings?part=folders',
      '/settings?part=recording',
      '/settings?part=appearance',
      '/settings?part=remote',
      '/settings?part=computer',
      flight,
      `${flight}/charts`,
      `${flight}/charts?part=arrival`,
      `${flight}/cut`,
      `${flight}/sound`,
      `${flight}/sound?part=effects`,
      `${flight}/sound?part=narration`,
      `${flight}/shorts`,
      `${flight}/shorts?part=highlight`,
      `${flight}/publish`,
      `${flight}/publish?part=thumbnail`,
      `${flight}/publish?part=texts`,
      `${flight}/publish?part=before`,
    ]) {
      await page.goto(path);
      await page.locator('main').waitFor();
      await page.waitForTimeout(500);
      await shot(
        page,
        `${name}-${
          path
            .replace('/?view=', '/flights-')
            .replace(/\W*part=/, '-')
            .split('/')
            .slice(1)
            .map((x) => x.replace(/^20.*/, 'log'))
            .join('-') || 'flights'
        }`,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        path,
      ).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'button, a:not(.skip), select, summary, input:not([type=checkbox], [type=radio], [type=range])',
          ),
        ]
          .filter((e) => e.checkVisibility())
          .map((e) => ({
            r: e.getBoundingClientRect(),
            t: `${e.className} ${e.textContent.slice(0, 30)}`,
            clip: e.closest('.clip'),
          }))
          .filter(({ r, clip }) => r.width > 0 && (r.height < 43.5 || (!clip && r.width < 43.5)))
          .map(({ r, t }) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
      );
      expect(
        small.filter((s) => !/wrap-link/.test(s)),
        path,
      ).toEqual([]);
    }
  });

test('what a kit lacks can be added while the film waits for a render', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  const path = `${link?.replace(/\/publish$/, '') ?? ''}/publish`;
  const id = path.split('/')[2] ?? '';
  await page.route(`**/api/flights/${id}`, async (route) => {
    const r = await route.fetch();
    const v = (await r.json()) as { films: object[] };
    await route.fulfill({
      response: r,
      json: { ...v, films: v.films.map((f) => ({ ...f, current: false })) },
    });
  });
  await page.route(`**/api/flights/${id}/kit`, async (route) => {
    const r = await route.fetch();
    const videos = [
      { of: 'highlight', name: 'Highlight', text: null, state: 'missing' },
      { of: '1', name: 'So low?', text: null, state: 'missing' },
    ];
    await route.fulfill({ response: r, json: { ...((await r.json()) as object), videos } });
  });
  let sent: unknown = null;
  await page.route(`**/api/flights/${id}/do/publish`, (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 409, json: { error: 'Not in this test.' } });
  });
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Render again' }).first()).toBeVisible();
  await expect(page.getByText(/nothing yet for the highlight and 1 Short/)).toBeVisible();
  await shot(page, '09-publish-add');
  await page.getByRole('button', { name: 'Add to the kit' }).click();
  await expect(page.getByText('Not in this test.')).toBeVisible();
  expect(sent).toMatchObject({ add: true });
});

test('a post takes a title and pictures with the user’s own words', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  const path = `${link?.replace(/\/publish$/, '') ?? ''}/publish`;
  const id = path.split('/')[2] ?? '';
  // As a Short has it: one title and one picture. Both tabs are there all the same.
  let alone = true;
  await page.route(`**/api/flights/${id}/kit`, async (route) => {
    if (!alone || route.request().method() !== 'GET') return route.fallback();
    const r = await route.fetch();
    const kit = (await r.json()) as {
      pieces: { parts: { label: string }[]; pictures: string[] }[];
    };
    const pieces = kit.pieces.map((p) => ({
      ...p,
      parts: p.parts.filter((x) => x.label !== 'Titles 2'),
      pictures: p.pictures.slice(0, 1),
    }));
    return route.fulfill({ response: r, json: { ...kit, pieces } });
  });
  await page.goto(path);
  const tab = (name: string) => page.getByRole('tab', { name });
  await expect(tab('Title')).toBeVisible();
  await expect(tab('Thumbnail')).toBeVisible();
  alone = false;
  await page.goto(`${path}?part=title`);
  const saves = page.waitForResponse(
    (r) => r.url().endsWith('/kit') && r.request().method() === 'PUT',
  );
  await page.getByLabel('Write your own title').fill('Madeira, my way');
  await page.getByLabel('Write your own title').press('Enter');
  await saves;
  await expect(page.getByRole('heading', { name: 'Madeira, my way' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Your own title' })).toBeChecked();
  await shot(page, '09-publish-own-title');

  await tab('Thumbnail').click();
  const pictures = page.getByRole('radio', { name: /^Thumbnail \d/ });
  await expect(pictures.first()).toBeVisible();
  const before = await pictures.count();
  const make = page.getByRole('form', { name: 'Make more with your words' });
  await page.getByText('Make more with your words').click();
  await expect(make.getByRole('button', { name: 'Make the picture' })).toBeDisabled();
  await make.getByRole('textbox', { name: /^First line/ }).fill('Night');
  await make.getByRole('textbox', { name: /^Second line/ }).fill('or day?');
  await make.getByRole('textbox', { name: /^Small line/ }).fill('Lisbon to Madeira');
  await make.getByRole('checkbox').nth(1).check();
  // The open form scrolls in its column: the page does not grow with it.
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
  ).toBeLessThanOrEqual(0);
  await shot(page, '09-publish-own-pictures');
  await page.setViewportSize({ width: 390, height: 900 });
  await shot(page, '09-publish-own-pictures-390');
  await page.setViewportSize({ width: 1440, height: 900 });
  await make.getByRole('button', { name: 'Make 2 pictures' }).click();
  await expect(make.getByText('Made. You find them above')).toBeVisible();
  await expect(pictures).toHaveCount(before + 2);
  await page
    .getByRole('img', { name: /^Thumbnail \d/ })
    .last()
    .click();
  await expect(pictures.last()).toBeChecked();
  // One that is not wanted is deleted after a second press, and Claude's pick is chosen again.
  await page.getByRole('button', { name: /^Delete thumbnail/ }).click();
  await shot(page, '09-publish-delete');
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(pictures).toHaveCount(before + 1);
  await expect(page.getByRole('radio', { name: 'Thumbnail 2' })).toBeChecked();
});

test('the link to the full video goes into the texts that ask for it', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  const path = `${link?.replace(/\/publish$/, '') ?? ''}/publish`;
  // As a Short's description has it.
  const hole = '[LINK TO THE FULL FLIGHT]';
  await page.route(`**/api/flights/${path.split('/')[2] ?? ''}/kit`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const r = await route.fetch();
    const kit = (await r.json()) as {
      pieces: { parts: { label: string; text: string }[]; holes: string[] }[];
    };
    const pieces = kit.pieces.map((p) => ({
      ...p,
      holes: [...p.holes, hole],
      parts: p.parts.map((x) =>
        x.label === 'Description' ? { ...x, text: `Watch the full flight: ${hole}` } : x,
      ),
    }));
    return route.fulfill({ response: r, json: { ...kit, pieces } });
  });
  await page.goto(`${path}?part=texts`);
  await expect(
    page.getByRole('region', { name: 'Description' }).getByText(`Watch the full flight: ${hole}`),
  ).toBeVisible();
  const field = page.getByLabel('Link to the full flight');
  await shot(page, '09-publish-link');
  await field.fill('youtu.be/abc123');
  const saves = page.waitForResponse(
    (r) => r.url().endsWith('/kit') && r.request().method() === 'PUT',
  );
  await field.press('Enter');
  await saves;
  await expect(
    page
      .getByRole('region', { name: 'Description' })
      .getByText('Watch the full flight: https://youtu.be/abc123'),
  ).toBeVisible();
  await page.reload();
  await expect(field).toHaveValue('https://youtu.be/abc123');
});

test('a posted video is marked, and the others lead to it', async ({ page }) => {
  await page.goto(door());
  const link = await page.getByRole('link', { name: /Lisbon to Madeira/ }).getAttribute('href');
  const path = `${link?.replace(/\/publish$/, '') ?? ''}/publish`;
  // As if the link to the film was given nowhere yet.
  const kit = `/api${path.replace('/flight/', '/flights/').replace(/publish$/, 'kit')}`;
  const cleared = await page.evaluate(async (url) => {
    const { choices } = (await (await fetch(url)).json()) as { choices: object };
    const body = JSON.stringify({ ...choices, fills: {} });
    const headers = { 'content-type': 'application/json' };
    return (await fetch(url, { method: 'PUT', headers, body })).ok;
  }, kit);
  expect(cleared).toBe(true);
  await page.goto(path);
  const form = page.getByRole('form', { name: 'Mark as posted' });
  const address = form.getByRole('textbox');
  await address.fill('javascript:alert(1)');
  await form.getByRole('button', { name: 'Mark as posted' }).click();
  await expect(form.getByText('This is not an address on the web')).toBeVisible();
  await address.fill('youtu.be/full');
  const saves = page.waitForRequest((r) => r.url().endsWith('/kit') && r.method() === 'PUT');
  await form.getByRole('button', { name: 'Mark as posted' }).click();
  expect((await saves).postDataJSON()).toMatchObject({
    fills: { '[LINK TO THE FULL FLIGHT]': 'https://youtu.be/full' },
  });
  const posted = page.getByRole('region', { name: 'Posted' });
  await expect(posted.getByRole('link', { name: 'https://youtu.be/full' })).toBeVisible();
  await expect(
    page.getByRole('tab', { name: 'YouTube: Lisbon to Madeira in one quiet evening, posted' }),
  ).toBeVisible();
  await shot(page, '09-publish-posted');

  // The same on Flights, as one branch of the flight's route.
  await page.goto('/');
  await page.getByRole('button', { name: 'Progress' }).click();
  const flights = page.getByRole('main');
  const film = flights
    .getByRole('listitem')
    .filter({ has: page.locator('a[href="https://youtu.be/full"]') })
    .last();
  await expect(film).toContainText('Film');
  await expect(film).toContainText('Posted done');
  await shot(page, '10-progress');
  await page.setViewportSize({ width: 390, height: 900 });
  await shot(page, '10-progress-390');
  await page.setViewportSize({ width: 1440, height: 900 });
  // It stays the way the flights are shown, until the pictures are asked for again.
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Progress' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Pictures' }).click();
  await expect(page.locator('.hero, .flights').first()).toBeVisible();
  await page.goto(path);
  await page.reload();
  await posted.getByRole('button', { name: 'Not posted after all' }).click();
  await expect(address).toHaveValue('https://youtu.be/full');
  await shot(page, '09-publish-not-posted');
});

test('the charts were found after landing, and are the user’s to change', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: /Lisbon to Madeira/ }).click();
  await page.getByRole('link', { name: 'Charts', exact: true }).click();
  const charts = page.getByRole('region', { name: 'Charts of this flight' });
  const row = (name: string) =>
    charts.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const end = (name: string) => charts.getByRole('tab', { name });
  await expect(charts.getByRole('article')).toHaveCount(2);
  // The other end says that a chart is missing on it.
  await expect(end('Arrival')).toContainText('1 chart is missing');
  await expect(end('Departure')).not.toContainText('missing');
  await end('Arrival').click();
  await expect(charts.getByRole('article')).toHaveCount(2);
  await expect(row('Approach')).toContainText('The list has no approach chart for this runway.');
  // This flight is a few seconds long, so no clip has room for one. That is said, and nothing changes.
  await charts.getByRole('button', { name: 'Put all 4 in the film' }).click();
  await expect(charts.getByRole('status')).toContainText('A chart needs a clip of six seconds');
  await shot(page, 'charts');

  // The user has a better one.
  const own = {
    name: 'Funchal parking.png',
    mimeType: 'image/png',
    buffer: await page.screenshot(),
  };
  await page.getByLabel('File for Replace: Arrival airport').setInputFiles(own);
  await expect(row('Arrival airport')).toContainText('Your file');
  await expect(row('Arrival airport').getByRole('article')).toHaveCount(1);
  await page.getByLabel('File for Add a file: Approach').setInputFiles(own);
  await expect(row('Approach')).toContainText('The route is not drawn on it yet.');

  // Another runway: what was found for the old one goes, the user's files stay.
  const flown = page.locator('.panel').filter({ hasText: 'What was flown' });
  // Both airports are known, so it is folded, with its answer on its line.
  await expect(flown.getByLabel('Runway').first()).toBeHidden();
  await flown.getByRole('heading', { name: 'What was flown' }).click();
  await flown.getByRole('group', { name: 'To' }).getByLabel('Runway').fill('99');
  await expect(flown).toContainText('A runway has a number up to 36');
  await flown.getByRole('group', { name: 'To' }).getByLabel('Runway').fill('23');
  await flown.getByRole('button', { name: 'Only save' }).click();
  await expect(row('Arrival route (STAR)')).toContainText('It was not looked for yet.');
  await expect(row('Arrival airport')).toContainText('Your file');
  await charts.getByRole('button', { name: 'Look for the missing charts' }).click();
  await expect(row('Arrival route (STAR)').getByRole('article')).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(row('Approach')).toContainText('The route is drawn on it.', { timeout: 30_000 });

  await row('Approach').getByRole('button', { name: 'Remove: Approach' }).click();
  await expect(row('Approach').getByRole('article')).toHaveCount(0);
  await shot(page, 'charts-changed');

  // Files saved in the flight's own folder are taken in by themselves, while the page is open.
  const id = decodeURIComponent(/flight\/([^/]+)/.exec(page.url())?.[1] ?? '');
  const folder = join(data, 'flights', id, 'assets', 'charts');
  writeFileSync(join(folder, 'AD2 approach 23.png'), own.buffer);
  writeFileSync(join(folder, 'Another airport.png'), own.buffer);
  await expect(charts).toContainText('new files in this flight’s folder for charts', {
    timeout: 15_000,
  });
  await expect(row('Approach')).toContainText('The route is drawn on it.', { timeout: 45_000 });
  await expect(charts).toContainText('Another airport.png');
  await expect(charts).toContainText('It is the chart of another airport.');
  await shot(page, 'charts-added');
});
