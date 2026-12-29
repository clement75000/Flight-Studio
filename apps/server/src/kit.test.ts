import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Job, Kit, ShortsView } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let dir = '';
let log = '';
const url = (what: string) => `/api/flights/${id}/${what}`;
const kit = async () => (await s.call<Kit>('GET', url('kit'))).body;
const states = async () => (await kit()).videos.map((x) => [x.of, x.state]);
const work = async (what: string, body: object = {}) => {
  const { id: job } = (await s.call<Job>('POST', url(what), body)).body;
  return until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
};
/** What Claude was asked last. */
const asked = () => readFileSync(log, 'utf8').trim().split('\n').at(-1) ?? '';

beforeAll(async () => {
  await s.start();
  log = join(s.tmp, 'asked.jsonl');
  process.env['FAKE_LOG'] = log;
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=20'],
    ...['-f', 'lavfi', '-i', 'sine=duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
  for (const kind of ['cut', 'render', 'highlight', 'shorts'])
    expect((await s.run(id, kind)).error, kind).toBe('');
}, 90_000);
afterAll(() => {
  delete process.env['FAKE_LOG'];
  return s.clear();
});

it('is made for the film alone while no other video is made', async () => {
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(asked()).toContain('no Shorts, no highlight');
  expect(asked()).toContain('with 5 distinct thumbnails of the 16:9 film');
  expect(await kit()).toMatchObject({ videos: [], problems: {} });
  expect((await kit()).pieces).toHaveLength(1);
  // There is nothing to add.
  expect((await work('do/publish', { add: true })).error).toContain('already has every video');
}, 60_000);

it('gets the highlight and the Shorts that were made since, and keeps the rest', async () => {
  expect((await work('highlight/make')).error).toBe('');
  expect((await work('shorts/make', { which: ['1', '2'] })).error).toBe('');
  expect(await states()).toEqual([
    ['highlight', 'missing'],
    ['1', 'missing'],
    ['2', 'missing'],
  ]);
  const film = join(dir, 'publish', 'youtube-lisbon-madeira.md');
  writeFileSync(film, `${readFileSync(film, 'utf8')}\nPosted already.\n`);
  // As many thumbnails as the user chose for each kind of video.
  s.config.save({ thumbnails: { film: 5, highlight: 4, short: 1 } });
  expect((await work('do/publish', { add: true })).error).toBe('');
  expect(asked()).toContain('make 4 distinct thumbnails with thumb.mjs');
  expect(asked()).toContain('make one upright cover (1080 × 1920)');
  expect(asked()).not.toContain('The slug is');
  expect(readFileSync(film, 'utf8')).toContain('Posted already.');
  expect((await states()).every(([, state]) => state === 'in')).toBe(true);

  // Each post has its own pictures, and the film keeps its five.
  const { pieces } = await kit();
  expect(pieces.map((p) => [p.file.split('-')[0], p.pictures.length])).toEqual([
    ['youtube', 5],
    ['highlight', 2],
    ['short', 3],
    ['short', 3],
  ]);
  // A Short is posted with the words it has on its own page.
  const [first] = (await s.call<ShortsView>('GET', url('shorts'))).body.shorts.list;
  const parts = pieces.find((p) => p.file.startsWith('short-1-'))!.parts;
  expect(parts.find((x) => x.label === 'Title')?.text).toBe(first!.name);
  expect(parts.find((x) => x.label === 'Description')?.text).toContain(first!.caption);
  // The link to the full flight is filled in once, for the highlight and every Short.
  expect(asked()).toContain('Watch the full flight: [LINK TO THE FULL FLIGHT]');
  for (const p of pieces.slice(1)) expect(p.holes).toEqual(['[LINK TO THE FULL FLIGHT]']);
}, 90_000);

it('makes pictures with the user’s words beside those that are there', async () => {
  const before = await kit();
  const short = before.pieces.find((p) => p.file.startsWith('short-1-'))!;
  const film = before.pieces[0]!;
  const shots = before.backs[short.file]!;
  expect(shots.length).toBeGreaterThan(0);
  const pictures = async (file: string) =>
    (await kit()).pieces.find((p) => p.file === file)!.pictures;
  const words = { first: 'night', second: 'or <day>', sub: 'Tenerife for $5' };

  // One for each shot, upright for a Short. Claude is not asked.
  const on = shots.slice(0, 2).map((b) => b.id);
  expect((await work('kit/pictures', { file: short.file, ...words, on })).error).toBe('');
  const stem = `miniatures/${short.file.replace('.md', '')}`;
  expect(await pictures(short.file)).toEqual([
    ...short.pictures,
    ...on.map((_, i) => `${stem}-own-${i + 1}.png`),
  ]);
  expect(JSON.parse(asked())).toMatchObject({
    format: 'cover',
    headline: ['NIGHT', 'OR ‹DAY>'],
    sub: 'TENERIFE FOR $$5',
  });
  expect(await pictures(film.file)).toEqual(film.pictures);

  // A picture of which Claude left the design is made again, with its own footage and place.
  const design = join(dir, 'package', 'thumbnails');
  mkdirSync(join(design, 'specs'), { recursive: true });
  copyFileSync(join(dir, 'publish', film.pictures[1]!), join(design, 'two.jpg'));
  copyFileSync(join(dir, 'publish', film.pictures[0]!), join(design, 'frame.jpg'));
  const spec = (file: string) =>
    writeFileSync(
      join(design, 'specs', 'thumbnail-2.json'),
      JSON.stringify({
        ...{ format: 'thumbnail', out: '../two.png', headline: ['OLD'], sub: 'OLD' },
        picture: { file, subject: [1, 2, 3, 4] },
      }),
    );
  // Never from a file that is not the flight's.
  spec('../../../../elsewhere.mp4');
  expect((await kit()).backs[film.file]!.some((b) => 'picture' in b)).toBe(false);
  spec('../frame.jpg');
  expect((await kit()).backs[film.file]![0]).toEqual({
    id: film.pictures[1],
    picture: film.pictures[1],
  });
  const again = { file: film.file, first: 'Madeira', on: [film.pictures[1]] };
  expect((await work('kit/pictures', again)).error).toBe('');
  const made = JSON.parse(asked()) as Record<string, unknown>;
  expect(made).toMatchObject({ headline: ['MADEIRA'], picture: { subject: [1, 2, 3, 4] } });
  expect(made).not.toHaveProperty('sub');
  expect(await pictures(film.file)).toEqual([
    ...film.pictures,
    'miniatures/lisbon-madeira-own-1.jpg',
  ]);

  // The long video and the highlight have the same three lines, each as it was written.
  for (const post of [film, before.pieces.find((p) => p.file.startsWith('highlight-'))!]) {
    const own = { first: 'World Tour', second: 'Tenerife to Agadir', sub: 'First leg' };
    const shot = (await kit()).backs[post.file]!.find((b) => 'seg' in b)!;
    const wanted = { file: post.file, ...own, on: [shot.id] };
    expect((await work('kit/pictures', wanted)).error, post.file).toBe('');
    expect(JSON.parse(asked()), post.file).toMatchObject({
      format: 'thumbnail',
      headline: ['WORLD TOUR', 'TENERIFE TO AGADIR'],
      sub: 'FIRST LEG',
    });
    const [last] = (await pictures(post.file)).slice(-1);
    expect(last).toMatch(/-own-\d+\.jpg$/);
    expect((await s.call('DELETE', url('kit/pictures'), { picture: last })).status).toBe(200);
  }

  // One that is not wanted goes, and only a picture of the kit can.
  const remove = async (picture: string) =>
    (await s.call('DELETE', url('kit/pictures'), { picture })).status;
  const mine = 'miniatures/lisbon-madeira-own-1.jpg';
  expect(await remove(mine)).toBe(200);
  expect(await pictures(film.file)).toEqual(film.pictures);
  expect(await remove(mine)).toBe(404);
  expect(await remove('../final.mp4')).toBe(404);
  expect(existsSync(join(dir, 'final.mp4'))).toBe(true);

  // What is not there is not made.
  const none = { ...again, on: ['../../x'] };
  expect((await s.call('POST', url('kit/pictures'), none)).status).toBe(409);
  const gone = { ...again, file: 'x.md' };
  expect((await s.call('POST', url('kit/pictures'), gone)).status).toBe(404);
}, 60_000);

it('puts the same three lines on a picture of every kind of video', async () => {
  const { pieces, backs } = await kit();
  for (const [kind, format] of [
    ['youtube', 'thumbnail'],
    ['highlight', 'thumbnail'],
    ['short', 'cover'],
  ] as const) {
    const { file } = pieces.find((p) => p.file.startsWith(`${kind}-`))!;
    const shot = backs[file]!.find((b) => 'seg' in b)!;
    const lines = { first: 'World tour', second: 'Tenerife to Agadir', sub: 'First leg' };
    const made = await work('kit/pictures', { file, ...lines, on: [shot.id] });
    expect(made.error, kind).toBe('');
    expect(JSON.parse(asked()), kind).toMatchObject({
      format,
      headline: ['WORLD TOUR', 'TENERIFE TO AGADIR'],
      sub: 'FIRST LEG',
    });
  }
}, 60_000);

it('knows a video that was made again, and leaves out one that is not up to date', async () => {
  // Another size, and newer than the copy in the kit.
  appendFileSync(join(dir, 'shorts', 'short-1.mp4'), 'x');
  const made = join(dir, 'studio', 'shorts-made.json');
  const all = JSON.parse(readFileSync(made, 'utf8')) as Record<string, { bytes: number }>;
  all['1']!.bytes++;
  writeFileSync(made, JSON.stringify(all));
  const { list } = (await s.call<ShortsView>('GET', url('shorts'))).body.shorts;
  await s.call('PUT', url('shorts'), {
    list: list.map((x) => (x.id === '2' ? { ...x, branding: !x.branding } : x)),
  });
  expect(await states()).toEqual([
    ['highlight', 'in'],
    ['1', 'changed'],
    ['2', 'old'],
  ]);
  expect((await work('do/publish', { add: true })).error).toBe('');
  expect(asked()).toContain('short-1-');
  expect(asked()).not.toContain('short-2-');
  expect((await states())[1]).toEqual(['1', 'in']);
}, 60_000);

it('is made for every video at once when nothing is there', async () => {
  rmSync(join(dir, 'publish'), { recursive: true });
  expect((await s.run(id, 'publish')).error).toBe('');
  expect((await kit()).pieces.map((p) => p.file.split('-')[0])).toEqual([
    'youtube',
    'highlight',
    'short',
  ]);
  expect(existsSync(join(dir, 'publish', 'videos', 'lisbon-madeira.mp4'))).toBe(true);
}, 60_000);

it('keeps which videos the user posted, and where', async () => {
  const posted = async () => (await kit()).posted;
  const mark = (of: string, link = '') =>
    s.call<{ error?: string }>('PUT', url(`posted/${of}`), { link });
  expect(await posted()).toEqual({});
  await mark('film', 'youtu.be/abc');
  await mark('highlight');
  await mark('1');
  const first = await posted();
  expect(first).toMatchObject({
    film: { link: 'https://youtu.be/abc' },
    highlight: { link: '' },
    1: { link: '' },
  });
  // Another address, the same day it was posted.
  await mark('film', 'https://youtu.be/def');
  expect((await posted())['film']).toEqual({ at: first['film']!.at, link: 'https://youtu.be/def' });
  expect((await mark('film', 'javascript:alert(1)')).status).toBe(422);
  expect((await mark('99')).status).toBe(404);
  await s.call('DELETE', url('posted/film'));
  expect((await posted())['film']).toBeUndefined();

  // Another highlight in its place is not posted; the same one is.
  const file = join(dir, 'studio', 'highlight.json');
  const was = readFileSync(file, 'utf8');
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(was) as object), story: 'Another one' }));
  expect((await posted())['highlight']).toBeUndefined();
  writeFileSync(file, was);
  expect((await posted())['highlight']).toBeDefined();

  // The number of a deleted Short may be used again. Its texts stay in the kit, and so does that it was posted.
  const text = (await kit()).videos.find((x) => x.of === '1')!.text!;
  await s.call('DELETE', url('shorts/1'));
  const left = await posted();
  expect(left['1']).toBeUndefined();
  expect(left[text]).toEqual(first['1']);
}, 60_000);
