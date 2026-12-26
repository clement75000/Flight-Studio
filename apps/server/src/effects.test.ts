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

it('plays a file of the user’s once they have said whose it is', async () => {
  // Dropped into the folder by hand: as good as one sent through the page.
  mkdirSync(join(dir, 'music', 'effects'), { recursive: true });
  tone(join(dir, 'music', 'effects', 'surf.mp3'), 2);
  tone(join(dir, 'music', 'effects', 'hit.wav'), 1);
  expect((await view()).files.map((f) => f.name).sort()).toEqual(['hit.wav', 'surf.mp3']);
  await edit('Waves', { file: 'surf.mp3' });
  const waves = (await view()).effects.list[0]!.id;
  expect((await view()).states[waves]).toBe('terms');
  expect(await film()).toMatchObject({ current: true });
  await change({
    terms: {
      'surf.mp3': { licence: 'cc-by', credit: 'Surf by Ana, CC BY 4.0' },
      'hit.wav': { licence: 'own', credit: '' },
    },
  });
  expect((await view()).states[waves]).toBe('playing');
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true });
  expect(rendered().credit).toBe('Surf by Ana, CC BY 4.0');
  expect(existsSync(join(dir, 'studio', 'mix.mp4.effects.json'))).toBe(false);
}, 40_000);

it('keeps to the effects that a render started with', async () => {
  const { effects } = await view();
  const { id: job } = (await s.call<Job>('POST', `/api/flights/${id}/do/render`)).body;
  await change({ list: effects.list.map((e) => ({ ...e, file: null })) });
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
  expect(list.map((e) => e.file)).toEqual(['surf.mp3', null, null]);
  expect(new Set(list.map((e) => e.id)).size).toBe(3);
  await change({ list: list.filter((_, i) => i !== 1) });
}, 40_000);

it('refuses what can’t be mixed before it renders, and says when a file or a clip is gone', async () => {
  await edit('Low hit', { file: 'hit.wav', from: 9 });
  expect((await s.run(id, 'render')).error).toContain('starts 9 s into its sound');
  await edit('Low hit', { from: 0, clip: 'gone' });
  rmSync(join(dir, 'music', 'effects', 'surf.mp3'));
  const v = await view();
  expect(Object.values(v.states)).toEqual(['gone', 'clip']);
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
    list: [{ ...e!, file, clip: 'c1' }],
    terms: { [file]: { licence: 'own', credit: '' } },
  });
  expect(Object.values((await view()).states)).toEqual(['gone']);
});
