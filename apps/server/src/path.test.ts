import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Kit, Recording } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());

it('records, cuts, edits, renders and makes the kit', async () => {
  const checks = (
    await s.call<{ id: string; state: string }[]>('POST', '/api/record/check', { mode: 'game' })
  ).body;
  expect(checks.filter((c) => c.state === 'bad')).toEqual([]);
  const rec = (
    await s.call<Recording>('POST', '/api/record/start', {
      mode: 'game',
      title: 'Lisbon to Madeira',
    })
  ).body;
  expect((await s.call('POST', '/api/record/start', { mode: 'game' })).status).toBe(409);
  await until(() => s.recordings.now?.state === 'recording' && s.recordings.now.bytes > 0);
  await s.call('POST', '/api/record/mark', {});
  // Work asked for during a recording waits for it to end.
  await s.call('POST', `/api/flights/${rec.flight}/do/prepare`, {});
  expect(s.jobs.running).toBe(false);
  await new Promise((r) => setTimeout(r, 7500));
  await s.call('POST', '/api/record/stop', {});
  await until(() => s.recordings.now?.state === 'done');
  void s.jobs.next();
  await s.ready(rec.flight);

  let v = await s.view(rec.flight);
  expect(v.takes[0]).toMatchObject({ ready: true, hasApp: false, health: { soundGaps: 0 } });
  expect(v.takes[0]?.seconds).toBeGreaterThan(7);
  expect(v.moments.some((m) => m.kind === 'mark')).toBe(true);
  expect(v.profile.length).toBeGreaterThan(3);

  // Claude's first try is refused by the edit engine; the second passes.
  expect((await s.run(v.id, 'cut', 'Make it calm')).state).toBe('done');
  v = await s.view(v.id);
  expect(v.cut?.clips.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
  expect(v.cut?.clips.every((c) => c.why)).toBe(true);
  expect(v.story).toContain('short hop');
  expect(v.spent.rows.map((r) => r.cost)).toEqual([0.25, 0.25]);

  const cut = v.cut!;
  const saved = await s.call<{ revision: string }>('PUT', `/api/flights/${v.id}/cut`, {
    cut: { ...cut, clips: cut.clips.slice(0, 2) },
    revision: v.revision,
  });
  expect(saved.status).toBe(200);
  expect(
    (await s.call('PUT', `/api/flights/${v.id}/cut`, { cut, revision: v.revision })).status,
  ).toBe(409);
  // A cut can't make the edit engine read or write outside the flight.
  const [clip] = cut.clips;
  const now = await s.view(v.id);
  for (const change of [
    { clips: [{ ...clip, still: { file: 'C:/Users/me/private.png' } }] },
    { clips: [{ ...clip, seg: '../../other/segments/01-take' }] },
    { beds: { 'x/../../../y': { in: 0, out: 20 } } },
  ])
    expect(
      (
        await s.call('PUT', `/api/flights/${v.id}/cut`, {
          cut: { ...now.cut, ...change },
          revision: now.revision,
        })
      ).status,
      JSON.stringify(change),
    ).toBe(422);
  expect((await s.view(v.id)).revision).toBe(now.revision);
  // What was made by hand in the folder can still be edited.
  const edl = join(s.flights.folder(v.id), 'edl.json');
  const before = readFileSync(edl, 'utf8');
  const byHand = { ...now.cut!, clips: [{ ...clip!, still: { file: 'E:/charts/sid.png' } }] };
  writeFileSync(edl, JSON.stringify(byHand));
  const edited = { ...byHand, clips: [{ ...byHand.clips[0], title: 'New' }] };
  expect(
    (
      await s.call('PUT', `/api/flights/${v.id}/cut`, {
        cut: edited,
        revision: s.flights.revision(v.id),
      })
    ).status,
  ).toBe(200);
  writeFileSync(edl, before);
  expect((await s.run(v.id, 'note', 'Shorter taxi')).state).toBe('done');
  // Of its two changes one is about a clip that was just taken out: only the other is offered.
  expect((await s.view(v.id)).proposal?.ops).toMatchObject([{ clip: 'c1' }]);
  expect((await s.run(v.id, 'critic')).state).toBe('done');

  expect((await s.run(v.id, 'render')).error).toBe('');
  v = await s.view(v.id);
  expect(v.films).toMatchObject([{ file: 'final.mp4', current: true }]);
  const part = await s.call('GET', `/media/${v.id}/final.mp4`, undefined, { range: 'bytes=0-99' });
  expect([part.status, part.type]).toEqual([206, 'video/mp4']);

  expect((await s.run(v.id, 'publish')).error).toBe('');
  const kit = (await s.call<Kit>('GET', `/api/flights/${v.id}/kit`)).body;
  expect(kit.pieces[0]?.pictures).toHaveLength(5);
  expect(kit.pieces[0]?.holes).toEqual(['[LIVERY AUTHOR]']);
  // A choice for a video without a file of its own is kept beside the kit.
  const choices = {
    titles: { 'video.md': 'The approach pilots talk about' },
    pictures: {},
    own: { 'video.md': 'My own words' },
    fills: { '[LIVERY AUTHOR]': 'Ana' },
  };
  expect((await s.call('PUT', `/api/flights/${v.id}/kit`, choices)).status).toBe(200);
  const again = (await s.call<Kit>('GET', `/api/flights/${v.id}/kit`)).body;
  expect(again).toEqual({ ...kit, choices });
  expect(kit).toMatchObject({ stale: false, pieces: [{ pick: 'miniatures/02.jpg' }] });

  // Other posts come after the long film, which the pictures belong to. A new render leaves the kit behind.
  const posts = join(s.flights.folder(v.id), 'publish');
  writeFileSync(join(posts, 'social.md'), '# Social\n\n## Discord\n> New film\n');
  // Music mixed in after the render makes the kit's film another size, not an older one.
  appendFileSync(join(posts, kit.pieces[0]!.video!), 'music');
  expect((await s.call<Kit>('GET', `/api/flights/${v.id}/kit`)).body.stale).toBe(false);
  appendFileSync(join(s.flights.folder(v.id), 'final.mp4'), 'x');
  const later = (await s.call<Kit>('GET', `/api/flights/${v.id}/kit`)).body;
  expect(later.stale).toBe(true);
  expect(later.pieces.map((p) => [p.title, p.pictures.length])).toEqual([
    ['YouTube: Lisbon to Madeira in one quiet evening', 5],
    ['Social', 0],
  ]);
}, 90_000);

it('downloads a published file under its own name, whole or from where it stopped', async () => {
  const id = s.flights.create('To download');
  const videos = join(s.flights.folder(id), 'publish', 'videos');
  mkdirSync(videos, { recursive: true });
  writeFileSync(join(videos, 'Île de Ré, “full”.mp4'), '0123456789');
  const url = `/media/${id}/publish/videos/${encodeURIComponent('Île de Ré, “full”.mp4')}`;
  const ask = (method: 'GET' | 'HEAD', at: string, headers = {}) =>
    s.app.inject({ method, url: at, headers: { ...s.headers, ...headers } });
  // Played on the page, saved when asked to.
  expect((await ask('GET', url)).headers['content-disposition']).toBeUndefined();
  for (const at of [`${url}?download`, `${url}?v=12&download`]) {
    const r = await ask('GET', at);
    expect([r.statusCode, r.body, r.headers['content-type']]).toEqual([
      200,
      '0123456789',
      'video/mp4',
    ]);
    const how = String(r.headers['content-disposition']);
    expect(how).toMatch(/^attachment; /);
    expect(decodeURIComponent(/filename\*=UTF-8''(\S+)/.exec(how)?.[1] ?? '')).toBe(
      'Île de Ré, “full”.mp4',
    );
  }
  const rest = await ask('GET', `${url}?download`, { range: 'bytes=6-' });
  expect([rest.statusCode, rest.body, rest.headers['content-range']]).toEqual([
    206,
    '6789',
    'bytes 6-9/10',
  ]);
  // Asked for its size first, as some browsers do: they send no origin with that.
  const { origin: _, ...plain } = s.headers;
  const size = await s.app.inject({ method: 'HEAD', url: `${url}?download`, headers: plain });
  expect([size.statusCode, size.headers['content-length'], size.body]).toEqual([200, '10', '']);
  // It opens nothing that is not shown.
  writeFileSync(join(videos, 'page.html'), 'x');
  for (const p of [
    'edl.json',
    'studio/flight.json',
    'publish/videos/page.html',
    '..%2f..%2fdata%2fkey',
  ])
    expect((await ask('GET', `/media/${id}/${p}?download`)).statusCode, p).toBe(404);
});

it('shows only films, pictures and texts from inside a flight', async () => {
  const [f] = (await s.call<{ id: string }[]>('GET', '/api/flights')).body;
  for (const p of [
    'edl.json',
    'studio/flight.json',
    '..%2f..%2fdata%2fkey',
    '../../data/settings.json',
    '%2e%2e/%2e%2e/data/key.txt',
  ])
    expect((await s.call('GET', `/media/${f!.id}/${p}`)).status, p).toBe(404);
  expect((await s.call('GET', '/api/flights/..')).status).toBe(404);
});

it('plays a long video in pieces, so that waiting players leave the browser connections for the rest', async () => {
  const id = s.flights.create('To play');
  const size = 3 * 1024 * 1024;
  writeFileSync(join(s.flights.folder(id), 'final.mp4'), Buffer.alloc(size));
  const ask = async (range: string, more = '') => {
    const url = `/media/${id}/final.mp4${more}`;
    const r = await s.app.inject({ method: 'GET', url, headers: { ...s.headers, range } });
    return [r.statusCode, r.headers['content-range']];
  };
  expect(await ask('bytes=0-')).toEqual([206, `bytes 0-262143/${size}`]);
  // The last piece is what is left.
  expect(await ask(`bytes=${size - 10}-`)).toEqual([206, `bytes ${size - 10}-${size - 1}/${size}`]);
  // One that says where it ends gets all of it, and so does a download that goes on.
  expect(await ask('bytes=5-2000000')).toEqual([206, `bytes 5-2000000/${size}`]);
  expect(await ask('bytes=5-', '?download')).toEqual([206, `bytes 5-${size - 1}/${size}`]);
  expect((await ask(`bytes=${size}-`))[0]).toBe(416);
});
