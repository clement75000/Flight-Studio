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
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Check } from '@flight-studio/core';
import { findFfmpeg } from '@flight-studio/media';
import { argsFor, spentSince } from './claude';
import { TestServer } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());

it('lets nobody else in', async () => {
  expect((await s.call('GET', '/api/state', undefined, { cookie: '' })).status).toBe(401);
  expect((await s.call('GET', '/api/state', undefined, { host: 'evil.example' })).status).toBe(403);
  expect(
    (await s.call('POST', '/api/record/stop', {}, { origin: 'http://evil.example' })).status,
  ).toBe(403);
  expect((await s.call('POST', '/api/record/stop', {}, { origin: '' })).status).toBe(403);
  const enter = await s.app.inject({
    url: `/?key=${s.config.key}`,
    headers: { host: '127.0.0.1:4480' },
  });
  expect(enter.statusCode).toBe(302);
  expect(enter.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
});

it('takes a flights folder as File Explorer copies it, and says when it is gone', async () => {
  const was = s.config.settings.library;
  const put = (library: string) => s.call<{ library: string }>('PUT', '/api/settings', { library });
  expect((await put('Flights')).status).toBe(422);
  expect(s.config.settings.library).toBe(was);
  const dir = join(s.tmp, 'other flights');
  expect((await put(`"${dir}"`)).body.library).toBe(dir);
  const check = () => s.config.checks().find((c) => c.id === 'library');
  expect(check()?.state).toBe('ok');
  rmSync(dir, { recursive: true });
  expect(check()).toMatchObject({ state: 'bad', text: dir });
  // Record says it too, instead of an error of the system.
  const before = await s.call<Check[]>('POST', '/api/record/check', { mode: 'game' });
  expect(before.status).toBe(200);
  expect(before.body.find((c) => c.id === 'library')?.fix).toMatch(/can’t be found/);
  expect(before.body.some((c) => c.id === 'disk')).toBe(false);
  expect((await put(was)).status).toBe(200);
});

it('says which of music and voice is set up', () => {
  const given = process.env['FS_PYTHON'];
  delete process.env['FS_PYTHON'];
  const windows = process.platform === 'win32';
  const venv = join(s.config.data, 'music-venv');
  const add = (dir: string) => mkdirSync(join(venv, dir), { recursive: true });
  const packages = windows ? 'Lib/site-packages' : 'lib/python3/site-packages';
  const check = () => {
    const { state, text } = s.config.checks().find((c) => c.id === 'music')!;
    return `${state}: ${text}`;
  };
  try {
    expect(check()).toMatch(/^warn: Not set up/);
    add(windows ? 'Scripts/python.exe' : 'bin/python');
    add(`${packages}/numpy`);
    expect(check()).toMatch(/^warn: Music is ready/);
    add(`${packages}/edge_tts`);
    expect(check()).toBe('ok: Ready');
  } finally {
    rmSync(venv, { recursive: true, force: true });
    if (given !== undefined) process.env['FS_PYTHON'] = given;
  }
});

it('opens footage from elsewhere and never changes it', async () => {
  const dir = join(s.tmp, 'elsewhere');
  mkdirSync(dir);
  const file = join(dir, 'my flight.mp4');
  spawnSync(findFfmpeg()!, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=30:duration=4',
    '-pix_fmt',
    'yuv420p',
    file,
  ]);
  const before = [statSync(file).mtimeMs, readFileSync(file).length];
  const found = (
    await s.call<{ kind: string; takes: { name: string }[] }>('POST', '/api/inspect', {
      path: file,
    })
  ).body;
  expect(found).toMatchObject({ kind: 'video', takes: [{ name: 'my-flight' }] });
  const { id } = (
    await s.call<{ id: string }>('POST', '/api/open', {
      path: file,
      takes: ['my-flight'],
      title: '',
    })
  ).body;
  await s.ready(id);
  expect([statSync(file).mtimeMs, readFileSync(file).length]).toEqual(before);
  expect((await s.call('POST', '/api/inspect', { path: join(dir, 'nothing') })).status).toBe(404);
  writeFileSync(join(dir, 'a.txt'), 'x');
  expect((await s.call('POST', '/api/inspect', { path: join(dir, 'a.txt') })).status).toBe(422);
  expect(existsSync(join(dir, 'segments'))).toBe(false);
}, 60_000);

it('never writes over footage when two files have the same take name, and copies what it cannot link', async () => {
  const dir = join(s.tmp, 'twins');
  mkdirSync(dir);
  for (const [name, colour] of [
    ['my flight.mp4', 'red'],
    ['my-flight.mp4', 'blue'],
  ])
    spawnSync(findFfmpeg() ?? '', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=${colour}:size=320x180:rate=30:duration=8`,
      '-pix_fmt',
      'yuv420p',
      join(dir, name ?? ''),
    ]);
  const before = ['my flight.mp4', 'my-flight.mp4'].map((n) => readFileSync(join(dir, n)));
  const found = (await s.call<{ takes: { name: string }[] }>('POST', '/api/inspect', { path: dir }))
    .body;
  const takes = found.takes.map((t) => t.name);
  expect(takes).toEqual(['my-flight', 'my-flight-2']);
  const { id } = (await s.call<{ id: string }>('POST', '/api/open', { path: dir, takes })).body;
  const v = await s.ready(id);
  expect(v.takes).toHaveLength(2);
  // Its large picture is made when it is asked for, and at once when the user chooses another frame.
  const picture = join(v.folder, 'studio', 'cover.jpg');
  const get = () => s.call('GET', `/api/flights/${id}/cover`);
  expect(v.cover).toBe(0);
  expect(await get()).toMatchObject({ status: 200, type: 'image/jpeg' });
  expect((await s.view(id)).cover).toBeGreaterThan(0);
  const choose = (cover: object) => s.call('PATCH', `/api/flights/${id}`, { cover });
  const first = readFileSync(picture);
  expect((await choose({ seg: 'gone', at: 0 })).status).toBe(400);
  expect(readFileSync(picture)).toEqual(first);
  // Each take is one colour, so a frame of the other one is another picture.
  expect((await choose({ seg: v.takes[1]?.seg, at: 0.1 })).status).toBe(200);
  expect(readFileSync(picture)).not.toEqual(first);
  expect(['my flight.mp4', 'my-flight.mp4'].map((n) => readFileSync(join(dir, n)))).toEqual(before);

  // An editing copy cut short, and a file still on another disk: both are made good by the next try.
  const folder = v.folder;
  for (const f of ['my-flight.json', 'my-flight.copied'])
    rmSync(join(folder, 'studio', 'takes', f));
  writeFileSync(join(folder, 'segments', 'my-flight.game.mp4'), 'cut short');
  rmSync(join(folder, 'studio', 'source', 'my-flight.mp4'));
  writeFileSync(
    join(folder, 'studio', 'copies.json'),
    JSON.stringify([
      { take: 'my-flight', from: join(dir, 'my flight.mp4'), to: 'studio/source/my-flight.mp4' },
    ]),
  );
  expect((await s.view(id)).stage).toBe('recorded');
  expect((await s.run(id, 'prepare')).error).toBe('');
  expect((await s.view(id)).stage).toBe('ready');
  expect((await s.run(id, 'cut')).state).toBe('done');
  expect(readdirSync(join(folder, 'studio', 'sheets')).length).toBe(2); // one for each take
}, 60_000);

it('gives Claude no more than each step needs', () => {
  const o = { model: 'opus', effort: '', cap: 2, plugin: '/p' } as const;
  expect(argsFor({ may: 'none' }, o)).toEqual(
    expect.arrayContaining([
      '--tools',
      '',
      '--strict-mcp-config',
      '--model',
      'opus',
      '--max-budget-usd',
      '2',
    ]),
  );
  expect(argsFor({ may: 'none' }, o)).not.toContain('--effort');
  expect(argsFor({ may: 'none' }, { ...o, effort: 'high' }).slice(-4, -2)).toEqual([
    '--effort',
    'high',
  ]);
  const look = argsFor({ may: 'look' }, o);
  expect(look[look.indexOf('--tools') + 1]).toBe('Read');
  // What reads the web gets no files and no commands.
  const web = argsFor({ may: 'web' }, o);
  for (const flag of ['--tools', '--allowedTools'])
    expect(web[web.indexOf(flag) + 1]).toBe('WebSearch,WebFetch');
  for (const may of ['none', 'look', 'web', 'publish'] as const)
    expect(argsFor({ may }, o).join(' ')).not.toMatch(/dangerously|bypass/i);
});

it('charges a continued request only for what it added', () => {
  const u = (k: number) => ({
    m: {
      inputTokens: 10 * k,
      outputTokens: 10 * k,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUSD: k,
    },
  });
  expect(spentSince(u(3), u(1))).toEqual([
    { model: 'm', tokens: 40, cost: 2, split: { in: 20, out: 20, read: 0, write: 0 } },
  ]);
  expect(spentSince(u(1), u(3))).toEqual([
    { model: 'm', tokens: 20, cost: 1, split: { in: 10, out: 10, read: 0, write: 0 } },
  ]);
});
