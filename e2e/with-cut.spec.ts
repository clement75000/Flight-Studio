import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { data, door } from './data.ts';
import { findFfmpeg } from '../packages/media/src/tools';

const FOLDER = join(data, '2026-12-20-coast-to-coast');
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/shots/with-cut-${name}.png`, fullPage: true });
const film = (file: string, seconds: number, colour: string) =>
  spawnSync(findFfmpeg() ?? 'ffmpeg', [
    ...[
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `${colour}=size=640x360:rate=30:duration=${seconds}`,
    ],
    ...['-f', 'lavfi', '-i', `sine=frequency=300:duration=${seconds}`, '-pix_fmt', 'yuv420p', file],
  ]);

/** A recorded session that was edited outside the app, with invented words. */
function edited(): void {
  for (const d of ['video/01-coast', 'segments', 'assets'])
    mkdirSync(join(FOLDER, d), { recursive: true });
  film(join(FOLDER, 'video', '01-coast', 'game.mkv'), 20, 'testsrc2');
  film(join(FOLDER, 'segments', 'opener.game.mp4'), 3, 'smptebars');
  writeFileSync(join(FOLDER, 'assets', 'chart.png'), 'x');
  writeFileSync(join(FOLDER, 'final.mp4'), 'x');
  writeFileSync(
    join(FOLDER, 'marks.jsonl'),
    `${JSON.stringify({ step: '01-coast', startMs: 1000, gameStartMs: 1000 })}\n`,
  );
  const seg = '01-coast';
  writeFileSync(
    join(FOLDER, 'edl.json'),
    JSON.stringify({
      intro: { seg: 'opener', in: 0, out: 3, title: 'COAST TO COAST', drawn: true },
      clips: [
        { seg, in: 1, out: 5, phase: 'Gate', title: 'Early start', sparkle: 2 },
        {
          seg,
          in: 6,
          out: 11,
          phase: 'Taxi',
          notes: [{ at: 7, text: 'Lights on' }],
          still: { file: 'assets/chart.png', from: 0.5, to: 3 },
        },
        { seg, in: 12, out: 16, phase: 'Climb', title: 'Over the bay' },
        { seg, in: 16, out: 90, title: 'Long view' },
      ],
      // The camera changes twice in the second clip, half a second apart.
      cuts: { [seg]: { add: [8, 8.5] } },
      outro: { seg: 'closing', in: 0, out: 3, title: 'THANK YOU', drawn: true },
    }),
  );
}
const fits = async (page: Page) => {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  for (const b of await page
    .locator('.origin-note :is(button, summary), .panel button')
    .evaluateAll((all) =>
      all.filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().height),
    ))
    expect(b).toBeGreaterThanOrEqual(43.5);
};
const SIZES = [
  [1440, 900],
  [820, 1180],
  [360, 740],
] as const;

test.beforeAll(edited);
test.afterAll(() => {
  rmSync(FOLDER, { recursive: true, force: true });
});

test('goes on with a cut made elsewhere', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(door());
  const setup = page.getByLabel('Flights folder');
  const openFootage = page.getByRole('button', { name: 'Open footage' }).first();
  await expect(setup.or(openFootage)).toBeVisible();
  if (await setup.isVisible()) {
    await setup.fill(join(data, 'flights'));
    await page.getByRole('button', { name: 'Use this folder' }).click();
  }
  await openFootage.click();
  await page.getByLabel('Folder or video file').fill(FOLDER);
  await page.getByRole('button', { name: 'Look', exact: true }).click();
  const tick = page.getByRole('checkbox', { name: /Bring its cut too: 4 clips/ });
  await expect(tick).toBeChecked();
  await expect(
    page.getByText('Finished films in that folder stay there: final.mp4.'),
  ).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await shot(page, `open-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Left out first, and brought in later from the flight's own page.
  await tick.uncheck();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A cut made elsewhere' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make a first cut' })).toBeVisible({
    timeout: 45_000,
  });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await shot(page, `log-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: 'Cut', exact: true }).click();
  await page.getByRole('button', { name: 'Bring in that cut' }).click();
  await expect(page.getByRole('heading', { name: 'The film' })).toBeVisible({ timeout: 45_000 });
  const clips = page.getByLabel('Timeline').getByRole('listitem');
  await expect(clips).toHaveCount(6);

  const note = page.getByRole('region', { name: 'The cut you brought in' });
  await expect(note.getByText('2 things to mend')).toBeVisible();
  await shot(page, 'room');
  await note.getByText('This cut was made elsewhere.').click();
  await expect(note.getByText('“closing” is missing from that folder')).toBeVisible();
  await expect(note.getByText('sparkle. They stay in the file.')).toBeVisible();
  await expect(note.getByText('1 full-screen picture and 1 timed caption')).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await shot(page, `note-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await note.getByRole('button', { name: /^Show the clip: .*past the end/ }).click();
  await expect(page.getByRole('heading', { name: 'Long view' })).toBeVisible();

  // A title that is in the picture is not written again.
  await page.getByRole('button', { name: /^Opening/ }).click();
  await expect(page.getByLabel('Name in the chapters')).toHaveValue('COAST TO COAST');
  await expect(page.locator('.two-up .card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(4500);
  expect(Number(await page.getByLabel('Place in the film').inputValue())).toBeGreaterThan(3.1);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await note.getByRole('button', { name: 'Close this note' }).click();
  await expect(note).toBeHidden();

  // A cut that is here already is asked about first, and can be put back.
  const other = JSON.parse(readFileSync(join(FOLDER, 'edl.json'), 'utf8')) as { clips: object[] };
  writeFileSync(
    join(FOLDER, 'edl.json'),
    JSON.stringify({ ...other, clips: other.clips.slice(0, 2) }),
  );
  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await page.reload();
  // The editor has this cut open: it must still take the other one, and then this one again.
  await page.getByRole('link', { name: 'Cut', exact: true }).click();
  await expect(clips).toHaveCount(6);
  await page.getByRole('button', { name: /^Early start/ }).click();
  await page.getByRole('button', { name: 'Footage to: one second earlier' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await expect(page.getByText('was changed since you brought it in')).toBeVisible();
  await page.getByRole('button', { name: 'Bring in that cut' }).click();
  await shot(page, 'ask');
  await page.getByRole('button', { name: 'Replace my cut' }).click();
  await page.getByRole('link', { name: 'Cut', exact: true }).click();
  await expect(clips).toHaveCount(4);

  // The film is as long as its render: clips overlap in the dissolves, and the short shot is left out.
  const place = page.getByLabel('Place in the film');
  const seconds = Number(await place.getAttribute('max'));
  expect(Math.abs(seconds - 11.5)).toBeLessThan(0.2);
  await shot(page, 'length');
  await place.fill('5');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect
    .poll(async () => Number(await place.inputValue()), { timeout: 15_000 })
    .toBeGreaterThan(seconds - 0.2);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  await note.getByRole('button', { name: 'Put my cut back' }).click();
  await expect(clips).toHaveCount(6);

  // The picture over a clip is seen, and taken off. Undo puts it back.
  await clips.nth(2).getByRole('button').click();
  await page.getByRole('tab', { name: /^Edit clip/ }).click();
  const over = page.getByText('The film shows it over this clip.');
  await expect(over).toBeVisible();
  await shot(page, 'chart-on');
  await page.getByRole('button', { name: 'Take it off' }).click();
  await expect(over).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(over).toBeVisible();
  expect(errors).toEqual([]);
});
