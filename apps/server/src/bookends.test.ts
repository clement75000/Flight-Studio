import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { endingOf, filmSeconds, openerOf, type Cut } from '@flight-studio/core';
import { duration } from '@flight-studio/media';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let dir = '';
const path = (...p: string[]) => join(dir, ...p);
const save = async (cut: Cut) => {
  const { revision } = await s.view(id);
  expect((await s.call('PUT', `/api/flights/${id}/cut`, { cut, revision })).status).toBe(200);
};
/** What must not be left in the flight: links keep the footage on the disk. */
const left = () => [
  ...readdirSync(path('segments')).filter((n) => n.startsWith('_')),
  ...(existsSync(path('studio/bookends/segments')) ? ['links'] : []),
];

beforeAll(async () => {
  await s.start();
  const video = join(s.tmp, 'Morning.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=20'],
    ...['-f', 'lavfi', '-i', 'sine=duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Morning'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
}, 60_000);
afterEach(() => {
  delete process.env['FAKE_LAG'];
  delete process.env['FAKE_NO_EDGE'];
  delete process.env['FAKE_BUSY'];
});
afterAll(() => s.clear());

it('gives a flight without a known route an end screen, and no map', async () => {
  expect((await s.run(id, 'cut')).error).toBe('');
  const { cut } = await s.view(id);
  expect(openerOf(cut!)).toBeNull();
  expect(endingOf(cut!)?.shots).toHaveLength(1);
}, 60_000);

it('opens on the map once the flight was recorded from one place to another', async () => {
  const at = (n: number, lat: number, onGround: boolean) =>
    JSON.stringify({
      ...{ at: n * 1000, lat, lon: -16, alt: 0, agl: 0, ias: 0, gs: 0, vs: 0, heading: 0 },
      ...{ pitch: 0, bank: 0, onGround, brake: true, engines: 2, autopilot: false, gear: true },
      flaps: 0,
    });
  mkdirSync(path('logs'), { recursive: true });
  writeFileSync(
    path('logs/Morning.telemetry.jsonl'),
    [at(0, 32.7, true), at(5, 30, false), at(10, 28, true)].join('\n'),
  );
  expect((await s.run(id, 'cut')).error).toBe('');
  const { cut, screens, noOpener } = await s.view(id);
  expect(openerOf(cut!)).toMatchObject({ from: { lat: 32.7 }, to: { lat: 28 } });
  expect(noOpener).toBe('');
  expect(screens.title).toMatch(/^studio\/bookends\/title\.png\?/);
  for (const x of [screens.title!, screens.end!])
    expect((await s.call('GET', `/media/${id}/${x}`)).type).toContain('image/png');
  expect(left()).toEqual([]);
}, 60_000);

it('renders both into the film, and leaves the footage as it was', async () => {
  // One of the user's own, made with the skill: never written over.
  writeFileSync(path('segments/opener.mp4'), 'mine');
  const footage = statSync(path('segments/Morning.mp4')).mtimeMs;
  expect((await s.run(id, 'render')).error).toBe('');
  const { cut } = await s.view(id);
  // The stand-in for the edit engine cuts hard: the film is a little longer than the real one.
  const long = await duration(s.config.tools, path('final.mp4'));
  expect(long).toBeGreaterThan(filmSeconds(cut!) - 0.5);
  expect(long).toBeLessThan(filmSeconds(cut!) + 5);
  const engine = JSON.parse(readFileSync(path('studio/engine.json'), 'utf8')) as Cut;
  expect(engine.intro).toMatchObject({ seg: '_opener', in: 0, drawn: true });
  expect(readFileSync(path('final.chapters.txt'), 'utf8')).toMatch(/^0:00 \S/);
  expect(readFileSync(path('segments/opener.mp4'), 'utf8')).toBe('mine');
  expect(statSync(path('segments/Morning.mp4')).mtimeMs).toBe(footage);
  expect(left()).toEqual([]);
}, 60_000);

it('draws the pages again when the PC was too busy, and says so when that fails too', async () => {
  const pieces = () =>
    readdirSync(path('studio/bookends/package/bookends')).filter((n) => n.includes('.part'));
  const again = async () => {
    const { cut } = await s.view(id);
    const sub = `${cut!.intro.sub ?? ''}.`;
    await save({ ...cut!, intro: { ...cut!.intro, sub } });
    return (await s.run(id, 'render')).error;
  };
  process.env['FAKE_BUSY'] = 'once';
  expect(await again()).toBe('');
  expect(pieces()).toEqual([]);
  process.env['FAKE_BUSY'] = 'always';
  expect(await again()).toContain('choose “Use one plain shot”');
  expect(pieces()).toEqual([]);
  expect(left()).toEqual([]);
}, 60_000);

it('gives the preview the logo of the skill, and says so when it has none', async () => {
  const mine = join(s.tmp, 'skills');
  const have = vi.spyOn(s.config, 'have', 'get').mockReturnValue({ ffmpeg: '', skills: mine });
  const logo = () => s.call('GET', `/api/flights/${id}/logo`);
  try {
    expect((await logo()).status).toBe(404);
    const dir = join(mine, 'studio', 'products', 'shot-director');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'logo-1024.png'), 'png');
    expect(await logo()).toMatchObject({ status: 200, type: 'image/png' });
  } finally {
    have.mockRestore();
  }
});

it('forgets the picture of a page that says something else now', async () => {
  const { cut } = await s.view(id);
  await save({ ...cut!, intro: { ...cut!.intro, title: 'North – South' } });
  const { screens } = await s.view(id);
  expect(screens.title).toBeNull();
  expect(screens.end).not.toBeNull();
});

it('draws the pages again for other words, without Claude, and only then', async () => {
  const draw = async () => {
    const before = s.jobs.ended(id);
    expect((await s.call('POST', `/api/flights/${id}/pages`)).status).toBe(200);
    await until(() => s.jobs.ended(id) > before);
    return s.jobs.list.findLast((j) => j.kind === 'pages')!;
  };
  const { cut, screens, spent } = await s.view(id);
  expect(screens.title).toBeNull();
  process.env['FAKE_NO_EDGE'] = '1';
  expect((await draw()).state).toBe('failed');
  expect((await s.view(id)).screens.title).toBeNull();
  delete process.env['FAKE_NO_EDGE'];
  expect((await draw()).error).toBe('');
  const now = await s.view(id);
  expect(now.screens.title).toMatch(/^studio\/bookends\/title\.png\?/);
  expect(now.screens.title).not.toBe(screens.title);
  expect(now.cut).toEqual(cut);
  expect(now.spent.requests).toBe(spent.requests);
  // Nothing is old: the script isn't run.
  process.env['FAKE_NO_EDGE'] = '1';
  expect((await draw()).error).toBe('');
  expect(left()).toEqual([]);
}, 60_000);

it('chooses the shots for a cut that is there, and changes nothing else of it', async () => {
  const { cut } = await s.view(id);
  const { screen: _a, ...intro } = cut!.intro;
  const { screen: _b, ...outro } = cut!.outro;
  const plain = { ...cut!, intro, outro };
  await save(plain);
  // The first answer runs past the end of the take, and goes back.
  expect((await s.run(id, 'opener')).error).toBe('');
  const now = (await s.view(id)).cut!;
  expect(openerOf(now)?.shots).toHaveLength(2);
  expect(endingOf(now)?.shots).toHaveLength(1);
  expect(now).toEqual({
    ...plain,
    intro: { ...intro, screen: now.intro['screen'] },
    outro: { ...outro, screen: now.outro['screen'] },
  });
}, 60_000);

it('takes shots that lag only when there are no better ones', async () => {
  process.env['FAKE_LAG'] = '1';
  expect((await s.run(id, 'opener')).error).toBe('');
  expect(openerOf((await s.view(id)).cut!)).not.toBeNull();
}, 60_000);

it('still makes the cut when the pages can’t be drawn', async () => {
  process.env['FAKE_NO_EDGE'] = '1';
  expect((await s.run(id, 'cut')).error).toBe('');
  const { cut } = await s.view(id);
  expect(openerOf(cut!)).toBeNull();
  expect(endingOf(cut!)).toBeNull();
  expect(left()).toEqual([]);
}, 60_000);
