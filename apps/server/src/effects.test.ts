import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Effect, Effects, EffectsView, Job } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let dir = '';
const url = (what: string) => `/api/flights/${id}/${what}`;
const view = async () => (await s.call<EffectsView>('GET', url('effects'))).body;
const change = async (to: Partial<Effects>) =>
  s.call('PUT', url('effects'), { ...(await view()).effects, ...to });
const edit = async (name: string, to: Partial<Effect>) => {
  const { list } = (await view()).effects;
  return change({ list: list.map((e) => (e.name === name ? { ...e, ...to } : e)) });
};
const jobs = () => s.jobs.list.filter((j) => j.kind === 'effects');
/** Claude is asked by itself once the user has said whose a file is. */
const placed = async (count: number) => {
  const last = await until(() => {
    const j = jobs();
    return j.length === count && !['waiting', 'running'].includes(j.at(-1)!.state) && j.at(-1);
  });
  expect(last.error).toBe('');
};
const own = { licence: 'own' as const, credit: '' };
const tone = (file: string, seconds: number) =>
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=700:duration=${seconds}`, file],
  ]);
const film = async () => (await s.view(id)).films[0]!;
const rendered = () =>
  JSON.parse(readFileSync(join(dir, 'studio', 'rendered.json'), 'utf8')) as { credit: string };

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
  expect((await s.run(id, 'cut')).error).toBe('');
  expect((await s.run(id, 'render')).error).toBe('');
}, 60_000);
afterAll(() => s.clear());

it('says what to look for, and changes nothing in the film', async () => {
  expect((await s.run(id, 'effects', 'The coast')).error).toBe('');
  const v = await view();
  expect(v.effects.list.map((e) => [e.name, e.file])).toEqual([
    ['Waves', null],
    ['Low hit', null],
  ]);
  expect(Object.values(v.states)).toEqual(['idea', 'idea']);
  expect(await film()).toMatchObject({ current: true });
}, 40_000);

it('places and cuts the user’s files by itself once they have said whose they are', async () => {
  // Dropped into the folder by hand: as good as one sent through the page.
  const home = join(dir, 'music', 'effects');
  mkdirSync(home, { recursive: true });
  tone(join(home, 'surf.mp3'), 2);
  // Two takes with a silence between them.
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2.5'],
    ...['-af', "volume=0:enable='between(t,0.5,2)'", join(home, 'hit.wav')],
  ]);
  tone(join(home, 'alarm.wav'), 1);
  expect((await view()).files).toHaveLength(3);
  expect(await film()).toMatchObject({ current: true });
  expect(jobs()).toHaveLength(1);
  await change({
    terms: {
      'surf.mp3': { licence: 'cc-by', credit: 'Surf by Ana, CC BY 4.0' },
      ...{ 'hit.wav': own, 'alarm.wav': own },
    },
  });
  await placed(2);
  const { effects, states } = await view();
  expect(Object.values(states)).toEqual(['playing', 'playing']);
  const of = (file: string) => effects.list.find((e) => e.file === file)!;
  expect(of('surf.mp3')).toMatchObject({ role: 'background', places: [{ clip: 'c3', from: 0 }] });
  const hits = of('hit.wav').places;
  expect(hits.map((p) => p.clip)).toEqual(['intro', 'outro']);
  expect(hits[0]!.from).toBeCloseTo(0, 1);
  expect(hits[1]!.from).toBeCloseTo(2, 1);
  for (const p of hits) expect(p.seconds).toBeCloseTo(0.5, 1);
  expect(effects.left).toEqual({ 'alarm.wav': 'No alarm sounded on this flight.' });

  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true });
  expect(rendered().credit).toBe('Surf by Ana, CC BY 4.0');
  expect(existsSync(join(dir, 'studio', 'mix.mp4.effects.json'))).toBe(false);
}, 40_000);

it('asks once for each file by itself, and again when the user wants it', async () => {
  const { effects } = await view();
  await change({ list: effects.list.map((e) => ({ ...e, gain: 6 })) });
  expect(jobs()).toHaveLength(2);
  // Left out by Claude, and wanted all the same.
  await change({ left: {} });
  await placed(3);
  expect((await view()).effects.left).toHaveProperty('alarm.wav');
  // What the user left out is not brought back with the others.
  const { list: both } = (await view()).effects;
  const out = { 'alarm.wav': 'No', 'hit.wav': 'You left it out.' };
  await change({ list: both.filter((e) => e.file !== 'hit.wav'), left: out });
  const again = await s.call('POST', url('effects/place'), { text: 'Softer', again: true });
  expect(again.status).toBe(200);
  await placed(4);
  const { list } = (await view()).effects;
  expect(list.map((e) => [e.file, e.gain])).toEqual([['surf.mp3', 0]]);
  await change({ left: { 'alarm.wav': 'No' } });
  await placed(5);
  expect((await view()).effects.list).toHaveLength(2);
  expect((await s.call('POST', url('effects/place'), {})).status).toBe(200);
  const last = await until(
    () => jobs().length === 6 && jobs().at(-1)!.state === 'failed' && jobs().at(-1),
  );
  expect(last.error).toContain('There is no sound to place');
}, 40_000);

it('proposes changes to the sounds in a conversation, and makes them once accepted', async () => {
  const before = (await view()).effects;
  const [first] = before.list;
  const ask = async () => {
    expect((await s.run(id, 'note', 'The radio covers the captain')).error).toBe('');
    return (await s.view(id)).proposal;
  };
  const decide = (sounds: number[]) =>
    s.call('POST', url('proposal/decide'), { accepted: [], sounds });
  expect(await ask()).toMatchObject({
    ops: [],
    sounds: [{ was: { id: first!.id }, to: { places: [{ seconds: 1 }] } }],
  });
  expect((await s.view(id)).changes).toBe(1);
  expect((await view()).effects).toEqual(before);
  // Rejected and brought back.
  expect((await decide([])).status).toBe(200);
  expect((await view()).effects).toEqual(before);
  expect((await s.call('POST', url('proposal/back'))).status).toBe(200);
  // Left out by the user meanwhile: nothing is done, and it says why.
  await change({ list: before.list.slice(1) });
  const late = await s.call<{ error: string }>('POST', url('proposal/decide'), {
    ...{ accepted: [], sounds: [0] },
  });
  expect(late.status).toBe(409);
  expect((await s.view(id)).proposal).not.toBeNull();
  await change({ list: before.list });
  expect((await decide([0])).status).toBe(200);
  expect((await s.view(id)).proposal).toBeNull();
  const { list } = (await view()).effects;
  expect(list[0]).toEqual({ ...first, places: [{ ...first!.places[0], seconds: 1 }] });
  expect(list.slice(1)).toEqual(before.list.slice(1));
  await change(before);
}, 40_000);

it('keeps to the effects that a render started with', async () => {
  const { effects } = await view();
  const { id: job } = (await s.call<Job>('POST', `/api/flights/${id}/do/render`)).body;
  await change({ list: [], left: { 'surf.mp3': 'Out', 'hit.wav': 'Out', 'alarm.wav': 'Out' } });
  const done = await until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
  expect(done.error).toBe('');
  expect(await film()).toMatchObject({ current: false });
  await change(effects);
  expect(await film()).toMatchObject({ current: true });
}, 40_000);

it('keeps what has a file when Claude has new ideas', async () => {
  expect((await s.run(id, 'effects')).error).toBe('');
  const { list } = (await view()).effects;
  expect(list.filter((e) => e.file !== null)).toHaveLength(2);
  expect(list.filter((e) => e.file === null)).toHaveLength(2);
  expect(new Set(list.map((e) => e.id)).size).toBe(4);
  await change({ list: list.filter((e) => e.file !== null) });
}, 40_000);

it('refuses what can’t be mixed before it renders, and says when a file or a clip is gone', async () => {
  const hit = { clip: 'intro', after: 0, from: 9, seconds: null };
  await edit('Low hit', { places: [hit] });
  expect((await s.run(id, 'render')).error).toContain('starts 9 s into its sound');
  await edit('Low hit', { places: [{ ...hit, from: 0, clip: 'gone' }] });
  rmSync(join(dir, 'music', 'effects', 'surf.mp3'));
  const v = await view();
  expect(Object.values(v.states).sort()).toEqual(['clip', 'gone']);
  // Neither plays: the film is the picture again, and nobody is credited.
  expect((await s.run(id, 'render')).error).toBe('');
  expect(rendered().credit).toBe('');
  expect(await film()).toMatchObject({ current: true });
  const [first] = v.effects.list;
  expect((await change({ list: [first!, first!] })).status).toBe(422);
}, 60_000);

it('never reads a file outside its folder', async () => {
  tone(join(s.tmp, 'secret.wav'), 1);
  const [e] = (await view()).effects.list;
  const file = '../../../secret.wav';
  await change({
    list: [{ ...e!, file, places: [{ clip: 'c1', after: 0, from: 0, seconds: null }] }],
    terms: { [file]: own },
  });
  expect(Object.values((await view()).states)).toEqual(['gone']);
});

it('removes a sound the user added, and what played it is an idea again', async () => {
  const wav = join(dir, 'music', 'effects', 'hit.wav');
  await change({
    list: (await view()).effects.list.map((e) => ({
      ...{ ...e, file: 'hit.wav' },
      places: e.places.map((p) => ({ ...p, from: 0.5 })),
    })),
    terms: { 'hit.wav': own },
  });
  const remove = (file: string) =>
    s.call('DELETE', `${url('music')}?file=${encodeURIComponent(file)}`);
  expect((await remove('effects/../../edl.json')).status).toBe(404);
  expect((await remove('effects/hit.wav')).status).toBe(200);
  expect(existsSync(wav)).toBe(false);
  const v = await view();
  expect(v.files.map((f) => f.name)).toEqual(['alarm.wav']);
  expect(v.effects.terms).toEqual({});
  expect(v.effects.list.map((e) => [e.file, e.places[0]?.from])).toEqual([[null, 0]]);
});
