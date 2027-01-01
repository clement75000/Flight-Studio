import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { WHOLE, type Job, type Short, type ShortsView } from '@flight-studio/core';
import { duration } from '@flight-studio/media';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let dir = '';
const url = (what: string) => `/api/flights/${id}/${what}`;
const view = async () => (await s.call<ShortsView>('GET', url('shorts'))).body;
const save = (list: readonly Short[]) => s.call<{ error: string }>('PUT', url('shorts'), { list });
const make = async (...which: string[]) => {
  const { id: job } = (await s.call<Job>('POST', url('shorts/make'), { which })).body;
  return until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
};
const change = async (short: string, to: Partial<Short>) =>
  save((await view()).shorts.list.map((x) => (x.id === short ? { ...x, ...to } : x)));

beforeAll(async () => {
  await s.start();
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=20'],
    ...['-f', 'lavfi', '-i', 'sine=duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
  expect((await s.run(id, 'shorts')).error).toContain('first cut');
  expect((await s.run(id, 'cut')).error).toBe('');
}, 60_000);
afterAll(() => s.clear());

it('has three stories that keep the rules, framed on the aircraft', async () => {
  expect((await s.run(id, 'shorts', 'The coast')).error).toBe('');
  const v = await view();
  expect(v.shorts.list.map((x) => x.id)).toEqual(['1', '2', '3']);
  // The first answer was sent back: its opening was too slow.
  expect(v.views.every((x) => x.problems.length === 0 && x.file === null)).toBe(true);
  expect(v.shorts.list[0]!.clips.map((c) => c.box?.left ?? null)).toEqual([700, null, 700]);
  // The pictures for Claude are gone, and so are the working files of the script.
  expect(readdirSync(join(dir, 'studio', 'sheets')).filter((n) => n.startsWith('_'))).toEqual([]);
  expect(readdirSync(join(dir, 'edit', 'short'))).toEqual([]);
}, 60_000);

it('makes the videos that are asked for, and knows when one is old', async () => {
  expect((await make('1', '2')).error).toBe('');
  let v = await view();
  expect(v.views.map((x) => x.file)).toEqual(['shorts/short-1.mp4', 'shorts/short-2.mp4', null]);
  expect(v.views[0]!.current).toBe(true);
  // Three shots of two seconds, and the end screen.
  expect(await duration(s.config.tools, join(dir, 'shorts/short-1.mp4'))).toBeGreaterThan(8);
  expect(readdirSync(join(dir, 'studio')).filter((n) => /short-(render|branded)/.test(n))).toEqual(
    [],
  );
  // The words to post it with are not in the picture.
  await change('1', { caption: 'Another', name: 'Another' });
  expect((await view()).views[0]!.current).toBe(true);
  const [first] = (await view()).shorts.list;
  const clips = first!.clips.map((c) => ({ ...c, box: null }));
  await change('1', { clips });
  v = await view();
  expect(v.views[0]).toMatchObject({ current: false, file: 'shorts/short-1.mp4' });
  // A shot without a place shows the whole picture.
  expect((await make('1')).error).toBe('');
  const spec = JSON.parse(readFileSync(join(dir, 'studio', 'short.json'), 'utf8')) as {
    clips: { subject: number[] }[];
  };
  expect(spec.clips[0]!.subject).toEqual([WHOLE.left, WHOLE.top, WHOLE.right, WHOLE.bottom]);
}, 60_000);

it('is out of date once the skill can draw its captions', async () => {
  const was = (await view()).shorts.list;
  const clips = was[0]!.clips.map((c, i) => (i ? { ...c, text: 'Two minutes to go' } : c));
  await change('1', { clips });
  // The skills as they were before they had it.
  const skills = join(s.tmp, 'older');
  cpSync(s.config.tools.skills, skills, { recursive: true });
  rmSync(join(skills, 'studio', 'scripts', 'short-caption.mjs'));
  const old = vi.spyOn(s.config, 'have', 'get');
  old.mockReturnValue({ ...s.config.have, skills });
  try {
    expect((await make('1')).error).toBe('');
    expect((await view()).views[0]!.current).toBe(true);
  } finally {
    old.mockRestore();
  }
  expect((await view()).views[0]!.current).toBe(false);
  expect((await make('1')).error).toBe('');
  expect((await view()).views[0]!.current).toBe(true);
}, 60_000);

it('has an end screen as long as it is wanted', async () => {
  const before = (await view()).views[1]!;
  expect(before.current).toBe(true);
  await change('2', { branding: false });
  const now = (await view()).views[1]!;
  expect(now.current).toBe(false);
  expect(now.seconds).toBeLessThan(before.seconds - 1);
  expect((await make('2')).error).toBe('');
  expect(await duration(s.config.tools, join(dir, 'shorts/short-2.mp4'))).toBeCloseTo(6, 0);
}, 60_000);

it('has the music of the film, when it wants it', async () => {
  const song = join(s.tmp, 'song.wav');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=40'],
    // It begins almost silent.
    ...['-af', 'volume=0.01:enable=lt(t\\,19)', song],
  ]);
  const { mkdirSync, copyFileSync } = await import('node:fs');
  mkdirSync(join(dir, 'music', 'own'), { recursive: true });
  copyFileSync(song, join(dir, 'music', 'own', 'song.wav'));
  const terms = { licence: 'cc-by', credit: 'Song by Ana, CC BY 4.0' };
  await s.call('PUT', url('sound'), {
    on: { 'own/song.wav': true },
    terms: { 'own/song.wav': terms },
  });
  await change('2', { music: false });
  const v = await view();
  expect(v.music).toBe(true);
  // Only the one that uses it is old now.
  expect(v.views.map((x) => x.current)).toEqual([false, true, false]);
  const log = join(s.tmp, 'python.jsonl');
  process.env['FAKE_LOG'] = log;
  try {
    expect((await make('1')).error).toBe('');
  } finally {
    delete process.env['FAKE_LOG'];
  }
  expect((await view()).views[0]).toMatchObject({ current: true, credit: terms.credit });
  // In one piece, from the first phrase where the song is loud.
  const fit = readFileSync(log, 'utf8')
    .split('\n')
    .find((l) => l.includes('"cmd":"fit"'));
  expect(fit).toContain('"--start","19.200","--end","fade"');
}, 60_000);

it('refuses what can’t be made, and takes a video away with its Short', async () => {
  const { list } = (await view()).shorts;
  const [one, , three] = list;
  const inside = three!.clips.map((c, i) => ({ ...c, inside: i !== 1 }));
  await change('3', { clips: inside });
  expect((await make('3')).error).toContain('more than once');
  expect((await save([one!, one!])).status).toBe(422);
  // A page that does not know the newest Short yet leaves it there, and can't bring a deleted one back.
  expect((await save([one!, { ...one!, id: '9' }])).status).toBe(200);
  expect((await view()).shorts.list.map((x) => x.id)).toEqual(['1', '2', '3']);
  await s.call('DELETE', url('shorts/2'));
  expect((await save(list)).status).toBe(200);
  expect((await view()).shorts.list.map((x) => x.id)).toEqual(['1', '3']);
  expect(existsSync(join(dir, 'shorts', 'short-2.mp4'))).toBe(false);
  expect(existsSync(join(dir, 'shorts', 'short-1.mp4'))).toBe(true);
  // New ones come beside the ones that are there.
  expect((await s.run(id, 'shorts')).error).toBe('');
  expect((await view()).shorts.list.map((x) => x.id)).toEqual(['1', '3', '4', '5', '6']);
}, 60_000);
