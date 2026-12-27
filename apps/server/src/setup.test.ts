import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { THE_PC, type AppState, type Job } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
let given: string | undefined;
beforeAll(async () => {
  await s.start();
  given = process.env['FS_PYTHON'];
});
afterAll(async () => {
  if (given !== undefined) process.env['FS_PYTHON'] = given;
  await s.clear();
});
const music = () => s.config.checks().find((c) => c.id === 'music');

it('refuses what is set up already, and what it does not know', async () => {
  expect(music()).toMatchObject({ state: 'ok' });
  expect((await s.call('POST', '/api/setup/music')).status).toBe(409);
  expect((await s.call('POST', '/api/setup/numpy')).status).toBe(422);
  expect(s.jobs.list).toEqual([]);
});

it('sets up music and the voice as work on the PC, once at a time', async () => {
  delete process.env['FS_PYTHON'];
  expect(music()).toMatchObject({ state: 'warn', setup: 'music' });
  let end = () => {};
  s.install = async (_id, { data }) => {
    await new Promise<void>((r) => (end = r));
    const windows = process.platform === 'win32';
    const lib = windows ? 'Lib/site-packages' : 'lib/python3/site-packages';
    for (const d of [
      windows ? 'Scripts/python.exe' : 'bin/python',
      `${lib}/numpy`,
      `${lib}/edge_tts`,
    ])
      mkdirSync(join(data, 'music-venv', d), { recursive: true });
  };
  const job = (await s.call<Job>('POST', '/api/setup/music')).body;
  expect((await s.call('POST', '/api/setup/music')).status).toBe(409);
  const { body } = await s.call<AppState>('GET', '/api/state');
  expect(body.jobs).toMatchObject([{ flight: THE_PC, kind: 'setup-music', state: 'running' }]);
  end();
  await until(() => s.jobs.list.find((j) => j.id === job.id)?.state === 'done');
  expect(music()).toMatchObject({ state: 'ok', text: 'Ready' });
});
