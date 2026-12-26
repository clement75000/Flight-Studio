import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { FlightView, OpeningRoom, OriginCut } from '@flight-studio/core';
import { findFfmpeg } from '@flight-studio/media';
import { cameAlong } from './bring-cut';
import { disk } from './disk';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());
afterEach(() => vi.restoreAllMocks());

const film = (file: string, seconds: number, sound = true) => {
  const r = spawnSync(findFfmpeg() ?? '', [
    ...[
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=320x180:rate=30:duration=${seconds}`,
    ],
    ...(sound ? ['-f', 'lavfi', '-i', `sine=frequency=300:duration=${seconds}`] : []),
    ...['-pix_fmt', 'yuv420p', file],
  ]);
  expect(String(r.stderr)).toBe('');
};
const clips = [
  { seg: '01-day', in: 0, out: 4, phase: 'Gate', glow: 3, notes: [{ at: 1, text: 'Hello' }] },
  { seg: '01-day', in: 4, out: 8, still: { file: 'assets/chart.png', from: 0.6, to: 3 } },
];
const edl = {
  intro: { seg: 'opener', in: 0, out: 2, title: 'NORTH TO SOUTH', drawn: true },
  clips,
  outro: { seg: 'closer', in: 0, out: 2, title: 'THE END', drawn: true },
  sparkle: { much: true },
};
/** A sim-session folder with a cut in it, made by another edit script. */
function session(name: string, cut: object | string = edl): string {
  const dir = join(s.tmp, name);
  for (const d of ['video/01-day', 'segments', 'logs', 'assets'])
    mkdirSync(join(dir, d), { recursive: true });
  film(join(dir, 'video', '01-day', 'game.mkv'), 10);
  film(join(dir, 'segments', 'opener.game.mp4'), 2);
  film(join(dir, 'segments', 'closer.mp4'), 2);
  writeFileSync(join(dir, 'assets', 'chart.png'), 'a picture');
  writeFileSync(join(dir, 'final-music.mp4'), 'a film');
  writeFileSync(join(dir, 'edit-local.mjs'), "throw new Error('never run')");
  writeFileSync(
    join(dir, 'marks.jsonl'),
    `${JSON.stringify({ step: '01-day', startMs: 1000, gameStartMs: 1000 })}\n`,
  );
  writeFileSync(join(dir, 'edl.json'), typeof cut === 'string' ? cut : JSON.stringify(cut));
  return dir;
}
const everything = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((n) => [n, statSync(join(dir, n)).isFile() && readFileSync(join(dir, n), 'base64')]);
const open = async (path: string, cut?: boolean) =>
  (
    await s.call<{ id: string }>('POST', '/api/open', {
      path,
      takes: ['01-day'],
      title: 'North',
      ...(cut === undefined ? {} : { cut }),
    })
  ).body.id;
const settled = (id: string): Promise<FlightView> =>
  until(async () => {
    const jobs = s.jobs.list.filter((j) => j.flight === id);
    const failed = jobs.find((j) => j.state === 'failed');
    if (failed) throw new Error(failed.error);
    return jobs.every((j) => j.state === 'done') && (await s.view(id));
  });
const origin = async (id: string) =>
  (await s.call<OriginCut>('GET', `/api/flights/${id}/origin-cut`)).body;

it('opens a folder with its cut, plays what came along, and renders it', async () => {
  const dir = session('north');
  const before = everything(dir);
  expect((await s.call('POST', '/api/inspect', { path: dir })).body).toMatchObject({
    cut: { clips: 2, seconds: 10.4 },
    trouble: '',
    films: ['final-music.mp4'],
  });
  const id = await open(dir);
  // The cut is there at once, and waits for its footage.
  expect((await s.view(id)).cut?.clips).toHaveLength(2);
  expect((await s.view(id)).takes.some((t) => !t.ready)).toBe(true);
  const v = await settled(id);
  expect(v.takes.map((t) => [t.seg, t.ready])).toEqual([
    ['01-day', true],
    ['opener', true],
    ['closer', true],
  ]);
  for (const t of v.takes)
    expect(existsSync(join(v.folder, 'studio', 'takes', `${t.seg}.proxy.mp4`))).toBe(true);
  expect(cameAlong(v.folder)).toEqual({
    segments: ['opener', 'closer'],
    files: [
      'segments/opener.game.mp4',
      'segments/opener.mp4',
      'segments/closer.game.mp4',
      'segments/closer.mp4',
      'assets/chart.png',
    ],
  });
  const o = await origin(id);
  expect(o.offer).toBeNull();
  expect(o.brought).toMatchObject({ engine: '', before: null, seen: false });
  expect(o.brought?.changed).toEqual([expect.stringContaining('edit-local.mjs')]);

  // What nobody knows is still there after an edit.
  const cut = v.cut;
  if (!cut) throw new Error('no cut');
  await s.call('PUT', `/api/flights/${id}/cut`, {
    cut: { ...cut, clips: cut.clips.map((c, i) => (i ? c : { ...c, title: 'New' })) },
    revision: v.revision,
  });
  const file = JSON.parse(readFileSync(join(v.folder, 'edl.json'), 'utf8')) as object;
  expect(file).toMatchObject({ sparkle: { much: true }, intro: edl.intro });
  expect(file).toMatchObject({ clips: [{ ...clips[0], title: 'New' }, clips[1]] });

  // The engine is given no title for what has one, and the chapters keep the names.
  expect((await s.run(id, 'render')).error).toBe('');
  expect(readFileSync(join(v.folder, 'studio', 'render.log'), 'utf8')).not.toContain('NORTH');
  const chapters = readFileSync(join(v.folder, 'final.chapters.txt'), 'utf8');
  expect(chapters).toMatch(/^0:00 NORTH TO SOUTH\n[^]*THE END\n?$/);
  expect(everything(dir)).toEqual(before);
}, 90_000);

it('brings it into a flight that is open already, and gives the old cut back', async () => {
  const dir = session('south');
  const id = await open(dir, false);
  let v = await settled(id);
  expect(v.cut).toBeNull();
  expect((await origin(id)).offer).toEqual({ clips: 2, seconds: 10.4, again: false });
  expect((await s.run(id, 'cut')).error).toBe('');
  v = await s.view(id);
  const mine = v.cut;
  const url = `/api/flights/${id}/origin-cut`;
  expect((await s.call('POST', url, { revision: v.revision })).status).toBe(409);
  expect((await s.call('POST', url, { revision: 'old', replace: true })).status).toBe(409);
  expect((await s.view(id)).cut).toEqual(mine);
  expect((await s.view(id)).takes).toHaveLength(1);
  expect((await s.call('POST', url, { revision: v.revision, replace: true })).status).toBe(200);
  v = await settled(id);
  expect(v.cut?.intro.seg).toBe('opener');
  expect(v.takes).toHaveLength(3);
  expect((await origin(id)).offer).toBeNull();

  expect((await s.call('POST', `${url}/back`, { revision: v.revision })).status).toBe(200);
  expect((await s.view(id)).cut).toEqual(mine);
  expect((await origin(id)).brought).toBeNull();
  // Still known as footage the app can't make again.
  expect(cameAlong(v.folder).segments).toEqual(['opener', 'closer']);

  // Brought in again after its opening was made again: the new one is used, the old file is not written to.
  const old = join(s.tmp, 'old-opener.mp4');
  writeFileSync(old, readFileSync(join(dir, 'segments', 'opener.game.mp4')));
  rmSync(join(dir, 'segments', 'opener.game.mp4'));
  film(join(dir, 'segments', 'opener.game.mp4'), 3);
  v = await s.view(id);
  await s.call('POST', url, { revision: v.revision, replace: true });
  v = await settled(id);
  expect(v.takes.find((t) => t.seg === 'opener')?.seconds).toBeGreaterThan(2.9);
}, 90_000);

it('opens a cut that breaks rules, says what is missing, and copes with footage it can’t use', async () => {
  const dir = session('broken', {
    ...edl,
    clips: [
      ...clips,
      { seg: '01-day', in: 5, out: 500 },
      { seg: 'nowhere', in: 0, out: 5, still: { file: 'assets/none.png' } },
      { seg: '../../secret', in: 0, out: 5 },
    ],
  });
  film(join(dir, 'segments', 'closer.mp4'), 2, false); // no sound: the previews can't be made
  const id = await open(dir);
  const v = await settled(id);
  expect(v.cut?.clips).toHaveLength(4);
  expect(v.takes.map((t) => t.seg)).toEqual(['01-day', 'opener']);
  const b = (await origin(id)).brought;
  expect(b?.changed.join('\n')).toMatch(
    /Clip 5 has no usable[^]*“nowhere” is missing[^]*none\.png is missing[^]*“closer” can’t be used/,
  );
  expect(b?.engine).toMatch(/no segments\/nowhere\.mp4/);
  expect((await s.run(id, 'render')).state).toBe('failed');
  await s.call('POST', `/api/flights/${id}/origin-cut/seen`, {});
  expect((await origin(id)).brought?.seen).toBe(true);
}, 90_000);

it('says why a cut can’t be read, and still opens the footage', async () => {
  const dir = session('damaged', '{"clips": [');
  const found = (
    await s.call<{ cut: null; trouble: string }>('POST', '/api/inspect', { path: dir })
  ).body;
  expect(found.cut).toBeNull();
  expect(found.trouble).toMatch(/damaged/);
  const id = await open(dir);
  const v = await settled(id);
  expect(v.cut).toBeNull();
  expect((await origin(id)).trouble).toMatch(/damaged/);
  const url = `/api/flights/${id}/origin-cut`;
  expect((await s.call('POST', url, { revision: '' })).status).toBe(422);
  writeFileSync(join(dir, 'edl.json'), Buffer.alloc((2 << 20) + 1, ' '));
  expect((await origin(id)).trouble).toMatch(/too large/);
  rmSync(dir, { recursive: true });
  expect(await origin(id)).toEqual({ offer: null, trouble: '', brought: null });
}, 60_000);

it('copies what came along from another disk in the same job', async () => {
  const dir = session('far');
  const id = await open(dir);
  const { folder } = await settled(id);
  for (const f of ['segments/opener.game.mp4', 'studio/takes/opener.json']) rmSync(join(folder, f));
  writeFileSync(
    join(folder, 'studio', 'copies.json'),
    JSON.stringify([
      {
        take: 'opener',
        from: join(dir, 'segments', 'opener.game.mp4'),
        to: 'segments/opener.game.mp4',
      },
    ]),
  );
  expect((await s.view(id)).takes.find((t) => t.seg === 'opener')?.ready).toBe(false);
  expect((await s.run(id, 'prepare')).error).toBe('');
  expect((await s.view(id)).takes.every((t) => t.ready)).toBe(true);
}, 60_000);

it('counts what comes along in the space it needs, and refuses before anything changes', async () => {
  const dir = session('room');
  const id = await open(dir, false);
  await settled(id);
  const ask = async (cut: boolean) =>
    (
      await s.call<OpeningRoom>('POST', '/api/storage/opening', {
        path: dir,
        takes: ['01-day'],
        cut,
      })
    ).body;
  const editing = (await ask(true)).editing - (await ask(false)).editing;
  // Two previews of 2 seconds and the picture.
  expect(editing).toBeGreaterThan(0.3e6);
  expect(editing).toBeLessThan(0.6e6);
  const segments = join(dir, 'segments');
  vi.spyOn(disk, 'device').mockImplementation((p) =>
    Promise.resolve(p.startsWith(segments) ? 'b' : 'a'),
  );
  // Each has one file there, and two names in the flight.
  const bytes = ['opener.game.mp4', 'closer.mp4'].map((n) => statSync(join(segments, n)).size);
  expect(await ask(true)).toMatchObject({ copy: 2 * bytes.reduce((a, b) => a + b, 0) });
  expect(await ask(false)).toMatchObject({ copy: 0 });

  vi.spyOn(disk, 'free').mockResolvedValue(10);
  const { revision } = await s.view(id);
  expect((await s.call('POST', `/api/flights/${id}/origin-cut`, { revision })).status).toBe(507);
  const v = await s.view(id);
  expect([v.cut, v.takes.length]).toEqual([null, 1]);
  expect(cameAlong(v.folder).segments).toEqual([]);
}, 60_000);

it('frees only what the app made, and knows where the rest came from', async () => {
  const dir = session('freed');
  const id = await open(dir);
  const { folder } = await settled(id);
  const { files } = cameAlong(folder);
  const plan = (await s.call<{ stamp: string }>('GET', `/api/flights/${id}/free`)).body;
  expect((await s.call('POST', `/api/flights/${id}/free`, { stamp: plan.stamp })).status).toBe(200);
  for (const f of files) expect(existsSync(join(folder, f)), f).toBe(true);
  expect((await s.view(id)).takes.map((t) => t.ready)).toEqual([false, true, true]);
  const gone = await s.call<{ onlyHere: string[] }>('GET', `/api/flights/${id}/delete`);
  expect(gone.body.onlyHere).toEqual([]);
  expect((await s.run(id, 'prepare')).error).toBe('');
  expect((await s.view(id)).takes.every((t) => t.ready)).toBe(true);
}, 60_000);
