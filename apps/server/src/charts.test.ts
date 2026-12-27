import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { stillOf, type ChartsView, type Flown } from '@flight-studio/core';
import { TestServer } from './testing';

const s = new TestServer();
const log = join(s.tmp, 'asked.jsonl');
let id = '';
let dir = '';
const url = (more = '') => `/api/flights/${id}/charts${more}`;
const view = async () => (await s.call<ChartsView>('GET', url())).body;
const correct = (flown: Flown) => s.call<{ error?: string }>('PUT', url(), { flown });
const asked = () =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args: string[]; text: string });
const send = (name: string, kind: string, body: string, more = '') =>
  s.app.inject({
    method: 'POST',
    url: `${url()}?${new URLSearchParams({ name, kind }).toString()}${more}`,
    headers: { ...s.headers, 'content-type': 'application/octet-stream' },
    payload: Buffer.from(body),
  });
const unset = (...names: string[]) => {
  for (const n of names) Reflect.deleteProperty(process.env, n);
};

beforeAll(async () => {
  process.env['FAKE_LOG'] = log;
  await s.start();
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=60'],
    ...['-f', 'lavfi', '-i', 'sine=duration=60', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
}, 60_000);
beforeEach(() => {
  writeFileSync(log, '');
  unset('FAKE_BLIND', 'FAKE_GONE', 'FAKE_NO_STAND');
});
afterAll(async () => {
  unset('FAKE_LOG', 'FAKE_BLIND', 'FAKE_GONE', 'FAKE_NO_STAND');
  await s.clear();
});

it('says so when the flight can’t be read, and looks for nothing then', async () => {
  process.env['FAKE_BLIND'] = '1';
  const job = await s.run(id, 'charts');
  expect(job.error).toContain('Write them on the Charts page');
  expect(asked().some((a) => a.args.includes('WebSearch,WebFetch'))).toBe(false);
  expect((await view()).list).toEqual([]);
}, 30_000);

it('reads what was flown, finds the charts and draws on those that fit', async () => {
  expect((await s.run(id, 'charts')).error).toBe('');
  const v = await view();
  expect(v.flown).toMatchObject({ from: { icao: 'LPPT' }, to: { icao: 'LPMA', runway: '05' } });
  expect(v.seen).toContain('flight plan page');
  expect(v.list.map((c) => [c.kind, c.id, c.drawn, c.crop])).toEqual([
    ['departure-ground', 'lppt-ground', '', '500:700:50:50'],
    ['departure', 'lppt-sid', 'assets/lppt-sid.png', '500:700:50:50'],
    ['arrival', 'lpma-star', 'assets/lpma-star.png', '500:700:50:50'],
    ['arrival-ground', 'lpma-ground', 'assets/lpma-ground-stand-4.png', '500:700:50:50'],
  ]);
  expect(v.missing).toEqual([
    { kind: 'approach', why: 'The list has no approach chart for this runway.' },
  ]);
  // The skill's own files are where a session in Claude Code looks for them. The sheet that did not fit is gone.
  const spec = JSON.parse(
    readFileSync(join(dir, 'assets', 'lppt-sid.chart.json'), 'utf8'),
  ) as object;
  expect(spec).toMatchObject({ image: 'plain/lppt-sid.png', out: 'lppt-sid.png', runway: false });
  expect(existsSync(join(dir, 'assets', 'lpma-star.png.json'))).toBe(true);
  // On an airport chart the ring is round the stand, never the runway. Lisbon's stand is not known.
  const specOf = (n: string) =>
    JSON.parse(readFileSync(join(dir, 'assets', `${n}.chart.json`), 'utf8')) as object;
  const ends = (x: number, y: number) => [
    [300, 500],
    [x, y],
  ];
  expect(specOf('lpma-ground-stand-4')).toMatchObject({ route: false, runway: ends(300, 500) });
  expect(specOf('lpma-star')).toMatchObject({ runway: ends(340, 540) });
  expect(readdirSync(join(dir, 'assets')).filter((n) => /^lppt-ground.*json/.test(n))).toEqual([]);
  expect(existsSync(join(dir, 'assets', 'plain', 'lppt-sid-2.png'))).toBe(false);
  // Nothing that was only for Claude's eyes stays.
  expect(readdirSync(join(dir, 'studio', 'sheets')).filter((n) => n.startsWith('_'))).toEqual([]);
}, 60_000);

it('gives each request only what it needs', async () => {
  const flown = (await view()).flown;
  // Corrected by hand: the footage is not read again, and only what changed is looked for.
  await correct({ ...flown, sid: 'IXIDA 6N', approach: '' });
  expect((await view()).list.map((c) => c.kind)).toEqual([
    'departure-ground',
    'arrival',
    'arrival-ground',
  ]);
  expect((await s.run(id, 'charts')).error).toBe('');
  const [search, ...draws] = asked();
  expect(search?.args[search.args.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch');
  expect(search?.text).toContain('LPPT, runway 02, IXIDA 6N');
  expect(search?.text).not.toContain('LPMA');
  for (const private_ of ['Evening', dir, s.tmp]) expect(search?.text).not.toContain(private_);
  expect(draws.length).toBeGreaterThan(1);
  for (const d of draws) {
    expect(d.args[d.args.indexOf('--tools') + 1]).toBe('Read');
    expect(d.args[d.args.indexOf('--allowedTools') + 1]).toBe('Read(./studio/sheets/**)');
  }
}, 60_000);

it('looks for a stand again only when it is another, and shows the chart plain without one', async () => {
  const flown = (await view()).flown;
  const airport = async () => (await view()).list.find((c) => c.kind === 'arrival-ground');
  const picture = (await airport())?.picture ?? '';
  const sheet = readFileSync(join(dir, picture));
  const to = (stand: string) => correct({ ...flown, to: { ...flown.to, stand } });
  await to('');
  expect(await airport()).toMatchObject({ drawn: '', stand: '' });
  writeFileSync(log, '');
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(asked()).toEqual([]);

  // Not printed on the chart: no ring, no error, and it is not looked for twice.
  process.env['FAKE_NO_STAND'] = '1';
  await to('99');
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(asked()[0]?.text).toContain('"stand":"99"');
  expect(await airport()).toMatchObject({ drawn: '', stand: '99', crop: '500:700:50:50' });
  writeFileSync(log, '');
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(asked()).toEqual([]);

  unset('FAKE_NO_STAND');
  await to('4');
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(await airport()).toMatchObject({ drawn: 'assets/lpma-ground-stand-4.png', stand: '4' });
  expect(readFileSync(join(dir, picture)).equals(sheet)).toBe(true);
}, 60_000);

it('tells why a chart could not be downloaded', async () => {
  const flown = (await view()).flown;
  await correct({ ...flown, star: 'ABAVI 2P' });
  process.env['FAKE_GONE'] = '1';
  expect((await s.run(id, 'charts')).error).toBe('');
  // It asks once more for another link, then lets it be.
  expect(asked()).toHaveLength(2);
  expect((await view()).missing).toMatchObject([
    { kind: 'arrival', why: expect.stringContaining('the site answered 404') as string },
  ]);
  expect((await correct({ ...flown, to: { ...flown.to, icao: 'Funchal' } })).body.error).toContain(
    'four letters',
  );
}, 40_000);

it('takes a chart of the user’s, whole or not at all', async () => {
  const files = () => readdirSync(join(dir, 'assets', 'plain')).sort();
  const before = files();
  expect((await send('page.pdf', 'approach', '<html>')).statusCode).toBe(422);
  expect((await send('x.pdf', 'approach', '%PDF-1.4 broken')).json()).toMatchObject({
    error: 'No picture could be made of that file: the PDF could not be read',
  });
  expect(files()).toEqual(before);
  expect(readdirSync(join(dir, 'studio')).filter((n) => n.endsWith('.part'))).toEqual([]);
  expect((await send('../../LPMA RNP 05.pdf', 'approach', '%PDF-1.4 mine')).statusCode).toBe(200);
  const own = (await view()).list.find((c) => c.kind === 'approach');
  expect(own).toMatchObject({ id: 'lpma-approach', by: 'own', drawn: '' });
  expect(own?.title).not.toContain('/');
  // Claude draws on it, and leaves the others as they are.
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(asked().every((a) => !a.args.includes('WebSearch,WebFetch'))).toBe(false);
  expect((await view()).list.find((c) => c.kind === 'approach')?.drawn).toBe(
    'assets/lpma-approach.png',
  );
  // Another in its place: a new name, and the old file stays for the cuts that show it.
  await send('better.pdf', 'approach', '%PDF-1.4 mine', '&instead=lpma-approach');
  expect((await view()).list.filter((c) => c.kind === 'approach').map((c) => c.id)).toEqual([
    'lpma-approach-2',
  ]);
  expect(existsSync(join(dir, 'assets', 'lpma-approach.png'))).toBe(true);
}, 60_000);

it('lays the charts over the first cut, and credits who publishes them', async () => {
  expect((await s.run(id, 'cut')).error).toBe('');
  expect(asked()[0]?.text).toContain(
    'The studio lays charts of the flight over the dimmed picture',
  );
  const { cut } = await s.view(id);
  // The fake's cut has a taxi and an approach: what has no part of its own is left out.
  expect(cut?.clips.map((c) => stillOf(c)?.file ?? '')).toEqual([
    'assets/plain/lppt-ground.png',
    '',
    '',
  ]);
  expect((await s.run(id, 'render')).error).toBe('');
  writeFileSync(log, '');
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(asked()[0]?.text).toContain('Charts: AIP Portugal (NAV). For simulation only.');
}, 60_000);

it('takes one off the list and keeps its files', async () => {
  expect((await s.call('DELETE', url('/lppt-ground'))).status).toBe(200);
  expect((await view()).list.some((c) => c.id === 'lppt-ground')).toBe(false);
  expect(existsSync(join(dir, 'assets', 'plain', 'lppt-ground.png'))).toBe(true);
  expect((await s.call('DELETE', url('/lppt-ground'))).status).toBe(404);
});

it('looks for none when Claude may not use the web, and says what to do', async () => {
  const { may } = s.config.settings;
  s.config.save({ may: { ...may, web: 'off' } });
  try {
    expect((await s.run(id, 'charts')).error).toBe('');
    expect(asked().some((a) => a.args.includes('WebSearch,WebFetch'))).toBe(false);
    expect((await view()).missing).toContainEqual({
      kind: 'departure-ground',
      why: expect.stringContaining('Turn it on under Settings') as string,
    });
  } finally {
    s.config.save({ may });
  }
  // Turned on again, it is looked for again.
  expect((await s.run(id, 'charts')).error).toBe('');
  expect((await view()).list.some((c) => c.kind === 'departure-ground')).toBe(true);
}, 60_000);
