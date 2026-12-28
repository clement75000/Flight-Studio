import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  endingOf,
  openerOf,
  type Cut,
  type Highlight,
  type HighlightView,
  type Job,
} from '@flight-studio/core';
import { duration } from '@flight-studio/media';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let dir = '';
const url = (what: string) => `/api/flights/${id}/${what}`;
const view = async () => (await s.call<HighlightView>('GET', url('highlight'))).body;
const make = async () => {
  const { id: job } = (await s.call<Job>('POST', url('highlight/make'))).body;
  return until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
};
const save = (h: Highlight) => s.call<{ error: string }>('PUT', url('highlight'), h);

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
  expect((await make()).error).toContain('no highlight');
  expect((await s.run(id, 'cut')).error).toBe('');
  expect((await s.run(id, 'render')).error).toBe('');
}, 60_000);
afterAll(() => s.clear());

it('is a cut of its own: the film and its cut stay as they are', async () => {
  const before = await s.view(id);
  // One of the user's own, made with the skill.
  writeFileSync(join(dir, 'highlight.mp4'), 'mine');
  expect((await s.run(id, 'highlight', 'The coast')).error).toBe('');
  const v = await view();
  expect(v.highlight!.cut.clips).toHaveLength(3);
  expect(v).toMatchObject({ problems: [], file: null });
  expect((await make()).error).toBe('');
  const made = await view();
  expect(made).toMatchObject({ current: true, file: 'shorts/highlight.mp4' });
  expect(await duration(s.config.tools, join(dir, made.file!))).toBeGreaterThan(8);
  const after = await s.view(id);
  expect([after.revision, after.cut, after.story]).toEqual([
    before.revision,
    before.cut,
    before.story,
  ]);
  expect(after.films).toEqual(before.films);
  expect(existsSync(join(dir, 'highlight.mp4'))).toBe(true);
  const left = readdirSync(join(dir, 'studio')).filter((n) => /render\.|candidate|mix/.test(n));
  expect(left.filter((n) => !['render.log', 'rendered.json'].includes(n))).toEqual([]);
}, 60_000);

it('opens on the map and closes on an end screen of its own, beside those of the film', async () => {
  const at = (n: number, lat: number, onGround: boolean) =>
    JSON.stringify({
      ...{ at: n * 1000, lat, lon: -16, alt: 0, agl: 0, ias: 0, gs: 0, vs: 0, heading: 0 },
      ...{ pitch: 0, bank: 0, onGround, brake: true, engines: 2, autopilot: false, gear: true },
      flaps: 0,
    });
  mkdirSync(join(dir, 'logs'), { recursive: true });
  writeFileSync(
    join(dir, 'logs/Evening.telemetry.jsonl'),
    [at(0, 32.7, true), at(5, 30, false), at(10, 28, true)].join('\n'),
  );
  const film = (await s.view(id)).screens;
  expect((await s.run(id, 'highlight', 'The branding screens')).error).toBe('');
  const { highlight, screens } = await view();
  const { cut } = highlight!;
  expect(openerOf(cut)).toMatchObject({ from: { lat: 32.7 }, to: { lat: 28 } });
  expect(endingOf(cut)).not.toBeNull();
  expect(screens.title).toMatch(/^studio\/bookends\/highlight\/title\.png\?/);
  expect((await s.call('GET', `/media/${id}/${screens.end!}`)).type).toContain('image/png');
  expect((await s.view(id)).screens).toEqual(film);
  expect((await make()).error).toBe('');
  const engine = JSON.parse(readFileSync(join(dir, 'studio/engine.json'), 'utf8')) as Cut;
  expect(engine.intro).toMatchObject({ seg: '_opener', drawn: true });
  expect(readdirSync(join(dir, 'segments')).filter((n) => n.startsWith('_'))).toEqual([]);
  // Other words need another picture, and only that is drawn.
  await save({ ...highlight!, cut: { ...cut, outro: { ...cut.outro, title: 'Good night' } } });
  expect((await view()).screens.end).toBeNull();
  const before = s.jobs.ended(id);
  await s.call('POST', url('pages'));
  await until(() => s.jobs.ended(id) > before);
  expect((await view()).screens.end).not.toBeNull();
  expect((await s.view(id)).screens).toEqual(film);
}, 60_000);

it('has the music of the film in its preview, once that is measured', async () => {
  expect((await view()).tune).toBeNull();
  mkdirSync(join(dir, 'music', 'own'), { recursive: true });
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=40'],
    join(dir, 'music', 'own', 'My song.wav'),
  ]);
  const track = 'own/My song.wav';
  await s.call('PUT', url('sound'), {
    on: { [track]: true },
    terms: { [track]: { licence: 'own' } },
  });
  expect(await view()).toMatchObject({ music: true, tune: null });
  expect((await s.run(id, 'highlight', 'With music')).error).toBe('');
  const { tune } = await view();
  expect(tune).toMatchObject({ file: 'music/own/My song.wav', heard: { bpm: 100 } });
  expect(tune!.heard!.seconds).toBeCloseTo(40, 0);
  expect((await s.call('GET', `/media/${id}/music/own/My%20song.wav`)).type).toContain('audio/wav');
}, 60_000);

it('knows when the video is old, and refuses what can’t be made', async () => {
  const h = (await view()).highlight!;
  const cut = { ...h.cut, clips: h.cut.clips.slice(1) };
  expect((await save({ ...h, cut })).status).toBe(200);
  expect(await view()).toMatchObject({ current: false, file: 'shorts/highlight.mp4' });
  await save({ ...h, cut: { ...cut, clips: cut.clips.map((c) => ({ ...c, out: 90 })) } });
  expect((await make()).error).toContain('past the end');
  // An old page can't put its changes on a new highlight.
  expect((await save({ ...h, story: 'Another' })).status).toBe(409);
}, 60_000);
