import { spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DeletePlan,
  FreePlan,
  Job,
  OpeningRoom,
  Recording,
  StorageView,
} from '@flight-studio/core';
import { findFfmpeg } from '@flight-studio/media';
import { windowsBin } from './bin';
import { disk } from './disk';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());
afterEach(() => vi.restoreAllMocks());

const put = (dir: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
};
const url = (id: string, what: string) => `/api/flights/${encodeURIComponent(id)}/${what}`;
const plan = async (id: string) => (await s.call<FreePlan>('GET', url(id, 'free'))).body;
const free = async (id: string, stamp?: string) =>
  s.call<{ bytes: number; left: number; error: string }>('POST', url(id, 'free'), {
    stamp: stamp ?? (await plan(id)).stamp,
  });
const deleting = async (id: string) => (await s.call<DeletePlan>('GET', url(id, 'delete'))).body;
const remove = (id: string, agreed: object = {}) =>
  s.call<{ kept: boolean; error: string }>('POST', url(id, 'delete'), agreed);
const sizes = async (id: string) =>
  (await s.call<StorageView>('GET', '/api/storage')).body.flights.find((f) => f.id === id);

/** What must be there after anything but a deletion. */
const KEPT = {
  'video/01-take/game.mkv': 'the only recording',
  'video/01-take/game.wav': 'its sound',
  'logs/01-take.telemetry.jsonl': '{}',
  'edl.json': '',
  'final.mp4': 'film',
  'publish/youtube.md': '# x',
  'studio/spent.jsonl': '',
  'studio/shotplan.json': '{}',
  'studio/chats/a.jsonl': '',
  'studio/history/edl-1.json': '{}',
  'studio/health/01-take.json': '{"health":{"seconds":60}}',
  'studio/takes/01-take.poster.jpg': 'poster',
  'studio/takes/01-take.speech.json': '[]',
  'segments/opener.game.mp4': 'brought in with a cut',
  'segments/notes.txt': 'the user’s own',
  'holiday.mov': 'who knows',
};
const GOES = {
  'segments/01-take.game.mp4': 'g'.repeat(3000),
  'segments/01-take.mp4': 'm'.repeat(3000),
  'segments/01-take.game.mp4.cuts.json': '{}',
  'studio/takes/01-take.proxy.mp4': 'p'.repeat(1000),
  'studio/takes/01-take.thumbs.jpg': 't',
  'studio/takes/01-take.wave.png': 'w',
  'studio/takes/01-take.json': '{"seconds":60,"every":1,"count":60}',
  'studio/takes/01-take.copied': '',
  'studio/sheets/01-take-1.jpg': 's',
  'edit/clip-00.mp4': 'c',
  'studio/01-take.join.mkv': 'left',
  'studio/render.mp4': 'left',
};
/** A flight recorded here and prepared, of made-up files. */
function flight(title: string): { id: string; dir: string } {
  const id = s.flights.create(title);
  const dir = s.flights.folder(id);
  const mark = { step: '01-take', startMs: 0, endMs: 60_000, gameStartMs: 0 };
  put(dir, { ...KEPT, ...GOES, 'marks.jsonl': `${JSON.stringify(mark)}\n` });
  rmSync(join(dir, 'edl.json'));
  return { id, dir };
}
const intact = (dir: string) => {
  for (const [name, text] of Object.entries(KEPT))
    if (name !== 'edl.json') expect(readFileSync(join(dir, name), 'utf8'), name).toBe(text);
};

describe('freeing space', () => {
  it('removes only what it can make again, as shown, and leaves the rest', async () => {
    const { id, dir } = flight('Allowlist');
    const p = await plan(id);
    expect(p.refused).toBe('');
    expect(p.files.map((f) => f.path).sort()).toEqual(Object.keys(GOES).sort());
    expect((await sizes(id))?.sizes).toMatchObject({ freeable: p.bytes });
    // Another list than the one that was shown removes nothing.
    writeFileSync(join(dir, 'edit', 'clip-01.mp4'), 'new');
    expect((await free(id, p.stamp)).status).toBe(409);
    expect(existsSync(join(dir, 'segments/01-take.game.mp4'))).toBe(true);

    const done = await free(id);
    expect(done).toMatchObject({ status: 200, body: { left: 0 } });
    expect(done.body.bytes).toBeGreaterThan(7000);
    for (const name of Object.keys(GOES)) expect(existsSync(join(dir, name)), name).toBe(false);
    intact(dir);
    const v = await s.view(id);
    expect(v.takes[0]).toMatchObject({ ready: false, freed: true, seconds: 60 });
    expect(v.freed).toBeGreaterThan(7000);
    expect((await sizes(id))?.sizes?.freeable).toBe(0);
    expect((await free(id)).status).toBe(409);
  });

  it('does not make them again after a restart or a new take, only when asked', async () => {
    const { id } = flight('Restart');
    expect(s.flights.unprepared()).not.toContain(id);
    await free(id);
    // `main.ts` prepares these when the app starts.
    expect(s.flights.unprepared()).not.toContain(id);
    const job = await s.run(id, 'cut');
    expect(job.error).toContain('were removed');
    expect((await s.view(id)).takes[0]?.ready).toBe(false);
  });

  it('refuses when the recording is gone, or the app’s part of it', async () => {
    const { id, dir } = flight('Lost');
    rmSync(join(dir, 'video/01-take/game.mkv'));
    expect((await plan(id)).refused).toContain('01-take');
    expect((await free(id)).status).toBe(409);
    writeFileSync(join(dir, 'video/01-take/game.mkv'), 'back');
    writeFileSync(join(dir, 'segments/01-take.pip.mp4'), 'the app');
    expect((await free(id)).status).toBe(409);
    expect(existsSync(join(dir, 'segments/01-take.game.mp4'))).toBe(true);
    writeFileSync(join(dir, 'video/01-take/app.mkv'), 'app');
    expect((await free(id)).status).toBe(200);
  });

  it('leaves the files of a take it did not prepare, and names that are shared', async () => {
    const { id, dir } = flight('Not mine');
    for (const f of ['json', 'copied']) rmSync(join(dir, `studio/takes/01-take.${f}`));
    const paths = async () => (await plan(id)).files.map((f) => f.path);
    expect((await paths()).filter((f) => /segments|takes|sheets/.test(f))).toEqual([]);
    writeFileSync(join(dir, 'studio/takes/01-take.copied'), '');
    linkSync(join(dir, 'segments/01-take.mp4'), join(s.tmp, 'mine.mp4'));
    expect(await paths()).toContain('segments/01-take.game.mp4');
    expect(await paths()).not.toContain('segments/01-take.mp4');
  });

  it('removes a copy cut short only while its original is there', async () => {
    const { id, dir } = flight('Part');
    const from = join(s.tmp, 'far.mkv');
    put(dir, {
      'video/02-take/game.mkv.part': 'half',
      'studio/copies.json': JSON.stringify([
        { take: '02-take', from, to: join('video', '02-take', 'game.mkv') },
      ]),
    });
    const has = async () =>
      (await plan(id)).files.some((f) => f.path === 'video/02-take/game.mkv.part');
    expect(await has()).toBe(false);
    writeFileSync(from, 'whole');
    expect(await has()).toBe(true);
  });

  it('leaves what came with a cut, and stops when it can’t tell what did', async () => {
    const { id, dir } = flight('With a cut');
    const mark = readFileSync(join(dir, 'marks.jsonl'), 'utf8');
    writeFileSync(join(dir, 'marks.jsonl'), `${mark}${mark.replace('01-take', 'opener')}`);
    const files = ['segments/opener.game.mp4', 'segments/opener.mp4'];
    put(dir, {
      'segments/opener.mp4': 'brought in',
      'studio/takes/opener.json': '{"seconds":5,"every":1,"count":5}',
      'studio/takes/opener.proxy.mp4': 'its preview',
      'studio/brought-in.json': 'torn',
    });
    expect((await plan(id)).refused).toContain('can’t be read');
    expect((await free(id)).status).toBe(409);
    writeFileSync(
      join(dir, 'studio/brought-in.json'),
      JSON.stringify({ segments: ['opener'], files }),
    );
    expect((await free(id)).status).toBe(200);
    for (const f of [...files, 'studio/takes/opener.proxy.mp4'])
      expect(existsSync(join(dir, f)), f).toBe(true);
    expect(existsSync(join(dir, 'segments/01-take.game.mp4'))).toBe(false);
    expect((await s.view(id)).takes.map((t) => t.ready)).toEqual([false, true]);
    expect((await deleting(id)).onlyHere).toContain('segments/opener.mp4');
  });

  it('never follows a junction out of the flight', async () => {
    const { id, dir } = flight('Junction');
    const outside = join(s.tmp, 'outside');
    put(outside, { '01-take.game.mp4': 'not yours', '01-take.mp4': 'not yours' });
    rmSync(join(dir, 'segments'), { recursive: true });
    symlinkSync(outside, join(dir, 'segments'), 'junction');
    expect((await plan(id)).files.some((f) => f.path.startsWith('segments'))).toBe(false);
    expect((await free(id)).status).toBe(200);
    expect(readdirSync(outside)).toHaveLength(2);
    // Deleting the flight is refused altogether.
    expect((await deleting(id)).refused).toContain('link to another place');
    expect((await remove(id, { onlyCopy: true, forGood: true })).status).toBe(409);
    // Nor is a flight that is itself a link.
    symlinkSync(dir, join(s.config.library, 'linked'), 'junction');
    expect((await free('linked', 'x')).status).toBe(409);
    expect((await remove('linked', { onlyCopy: true, forGood: true })).status).toBe(409);
    expect(existsSync(join(dir, 'marks.jsonl'))).toBe(true);
    expect(readdirSync(outside)).toHaveLength(2);
    rmSync(join(s.config.library, 'linked'));
  });
});

it('takes no tricks for a flight’s name', async () => {
  const { id, dir } = flight('Tricks');
  mkdirSync(join(s.tmp, 'data', 'studio'), { recursive: true });
  for (const bad of [
    '..',
    '../data',
    '..\\data',
    'nothing',
    `${id}.`,
    id.toUpperCase(),
    `${id}/video`,
    `${id}::$DATA`,
  ])
    for (const r of [await free(bad, 'x'), await remove(bad, { onlyCopy: true, forGood: true })])
      expect(r.status, bad).toBe(404);
  intact(dir);
  expect((await s.call('POST', url(id, 'free'), {})).status).toBe(422);
});

it('keeps out of the way of work, and work out of its way', async () => {
  const { id, dir } = flight('Busy');
  let end = () => {};
  const job = s.jobs.add(id, 'critic', () => new Promise<void>((r) => (end = r)));
  await until(() => s.jobs.running);
  expect((await plan(id)).refused).toContain('work that waits or runs');
  expect((await free(id)).status).toBe(409);
  expect((await remove(id, { onlyCopy: true })).status).toBe(409);
  end();
  await until(() => s.jobs.list.find((j) => j.id === job.id)?.state === 'done');

  const release = s.jobs.hold(id);
  // Windows finds the same folder under these names.
  for (const name of [id, id.toUpperCase(), `${id}.`]) {
    expect((await s.call('POST', url(name, 'do/prepare'), {})).status, name).toBe(409);
    const start = { mode: 'game', flight: name };
    expect((await s.call('POST', '/api/record/start', start)).status, name).toBe(409);
  }
  expect((await s.call('PUT', url(id, 'cut'), {})).status).toBe(409);
  expect((await free(id)).status).toBe(409);
  release();
  expect((await s.call('PUT', url(id, 'cut'), {})).status).toBe(422);
  intact(dir);

  const rec = (await s.call<Recording>('POST', '/api/record/start', { mode: 'game', title: 'On' }))
    .body;
  // Also another flight: the disk is the recording's.
  expect((await plan(id)).refused).toContain('recording is running');
  expect((await free(id)).status).toBe(409);
  expect((await remove(rec.flight, { onlyCopy: true })).status).toBe(409);
  expect((await s.call<StorageView>('GET', '/api/storage')).body).toMatchObject({
    recording: true,
  });
  await until(() => (s.recordings.now?.bytes ?? 0) > 0);
  await s.call('POST', '/api/record/stop', {});
  await s.ready(rec.flight);
}, 60_000);

describe('deleting a flight', () => {
  it('asks again for the only copy, and keeps it in the bin', async () => {
    const { id, dir } = flight('Only copy');
    const p = await deleting(id);
    expect(p).toMatchObject({ refused: '', bin: 'ready', origin: null, recordings: 2 });
    expect(p.onlyHere).toContain('video/01-take/game.mkv');
    expect((await remove(id)).status).toBe(409);
    intact(dir);
    expect((await remove(id, { onlyCopy: true })).body).toEqual({ kept: true });
    expect(existsSync(dir)).toBe(false);
    const [kept] = readdirSync(join(s.config.data, 'bin')).filter((n) => n.endsWith(id));
    intact(join(s.config.data, 'bin', kept ?? ''));
    expect((await s.call('GET', `/api/flights/${id}`)).status).toBe(404);
  });

  it('says when the bin can’t keep it, and then deletes only when told so', async () => {
    const { id, dir } = flight('Too big');
    const small = { look: () => Promise.resolve('small' as const), send: vi.fn() };
    const other = await s.server({ bin: small });
    const post = (body: object) =>
      other.inject({
        method: 'POST',
        url: url(id, 'delete'),
        headers: s.headers,
        payload: body,
      });
    expect((await post({ onlyCopy: true })).statusCode).toBe(409);
    intact(dir);
    expect((await post({ onlyCopy: true, forGood: true })).json()).toEqual({ kept: false });
    expect(small.send).not.toHaveBeenCalled();
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(`${dir}.deleting`)).toBe(false);
    await other.close();
  });

  it.runIf(process.platform === 'win32')('reads the settings of the real bin', async () => {
    // GitHub's machine and a user's may differ in what fits, never in what can't.
    expect(['ready', 'small', 'off', 'unknown']).toContain(await windowsBin.look(s.tmp, 1));
    expect(await windowsBin.look(s.tmp, 1e17)).not.toBe('ready');
    expect(existsSync(s.tmp)).toBe(true);
  });
});

describe('footage from elsewhere', () => {
  const dir = join(s.tmp, 'elsewhere');
  const file = join(dir, 'my flight.mp4');
  let id = '';
  beforeAll(async () => {
    mkdirSync(dir);
    const args = ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=9'];
    spawnSync(findFfmpeg() ?? '', [...args, '-pix_fmt', 'yuv420p', file]);
    const open = { path: file, takes: ['my-flight'] };
    id = (await s.call<{ id: string }>('POST', '/api/open', open)).body.id;
    await s.ready(id);
  }, 60_000);
  beforeEach(() => {
    expect(existsSync(file)).toBe(true);
  });

  it('takes no extra space, is freed, stays freed, and is made again when asked', async () => {
    const before = statSync(file);
    const size = (await sizes(id))?.sizes;
    expect(size?.recordings).toEqual({ own: 0, shared: before.size });
    expect(size?.freeable).toBeGreaterThan(0);
    expect((await free(id)).status).toBe(200);
    expect(statSync(file)).toMatchObject({ size: before.size, mtimeMs: before.mtimeMs });
    expect(s.flights.unprepared()).not.toContain(id);
    // Any preparation nobody asked for, such as the one after a new take, leaves it alone.
    const studio = s.studio.prepare(id, { signal: new AbortController().signal, say: () => {} });
    await studio;
    expect((await s.view(id)).takes[0]).toMatchObject({ ready: false, freed: true });
    expect((await s.view(id)).takes[0]?.seconds).toBeCloseTo(9, 0);

    const folder = s.flights.folder(id);
    writeFileSync(join(folder, 'studio', 'my-flight.join.mkv'), 'cut short');
    expect((await s.run(id, 'prepare')).error).toBe('');
    const v = await s.view(id);
    expect(v).toMatchObject({ stage: 'ready', freed: 0 });
    expect(existsSync(join(folder, 'studio', 'my-flight.join.mkv'))).toBe(false);
    expect(existsSync(join(folder, 'studio', 'freed.json'))).toBe(false);
  }, 60_000);

  it('tells room, a copy from another disk, and refuses only what can’t fit', async () => {
    const ask = async () =>
      (
        await s.call<OpeningRoom>('POST', '/api/storage/opening', {
          path: file,
          takes: ['my-flight'],
        })
      ).body;
    const space = vi.spyOn(disk, 'free').mockResolvedValue(100e9);
    expect(await ask()).toMatchObject({ copy: 0, state: 'ok', free: 100e9 });
    const device = vi
      .spyOn(disk, 'device')
      .mockImplementation((p) => Promise.resolve(p === file ? 'b' : 'a'));
    const bytes = statSync(file).size;
    expect(await ask()).toMatchObject({ copy: bytes, state: 'ok' });
    space.mockResolvedValue(bytes * 100);
    expect((await ask()).state).toBe('tight');
    space.mockResolvedValue(bytes - 1);
    expect((await ask()).state).toBe('no');
    const flights = s.flights.ids().length;
    const open = { path: file, takes: ['my-flight'] };
    expect((await s.call('POST', '/api/open', open)).status).toBe(507);
    expect(s.flights.ids()).toHaveLength(flights);
    device.mockRestore();

    space.mockResolvedValue(10);
    await free(id);
    const r = await s.call<Job & { error: string }>('POST', url(id, 'do/prepare'), {});
    expect([r.status, r.body.error]).toEqual([507, expect.stringContaining('enough space')]);
    space.mockRestore();
    expect((await s.run(id, 'prepare')).error).toBe('');
    expect((await s.run(id, 'cut')).error).toBe('');
    vi.spyOn(disk, 'free').mockResolvedValue(10);
    expect((await s.call('POST', url(id, 'do/render'), {})).status).toBe(507);
  }, 60_000);

  it('is deleted without a warning while the original is whole, and with one when it is not', async () => {
    expect((await deleting(id)).onlyHere).toEqual([]);
    const text = readFileSync(file);
    // The same data under the flight's own name is no proof of another copy.
    rmSync(file);
    expect((await deleting(id)).onlyHere).toEqual(['studio/source/my-flight.mp4']);
    writeFileSync(file, 'another film');
    expect((await deleting(id)).onlyHere).toHaveLength(1);
    writeFileSync(file, text);
    expect((await deleting(id)).onlyHere).toEqual([]);
    expect((await remove(id)).body).toEqual({ kept: true });
    expect(readFileSync(file)).toEqual(text);
  });
});

it('is not on the phone’s server', async () => {
  const phone = await s.remote.make();
  for (const [method, path] of [
    ['GET', '/api/storage'],
    ['POST', '/api/storage/opening'],
    ['POST', '/api/flights/:id/free'],
    ['POST', '/api/flights/:id/delete'],
  ] as const)
    expect(phone.hasRoute({ method, url: path }), path).toBe(false);
  await phone.close();
});
