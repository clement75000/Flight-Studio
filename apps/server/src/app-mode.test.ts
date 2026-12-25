import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Recording } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(async () => {
  await s.start();
  const rc = join(s.tmp, 'remote-cockpit');
  for (const d of [
    'apps/web',
    'node_modules/@playwright/test',
    'apps/web/node_modules/@playwright/test',
  ])
    mkdirSync(join(rc, d), { recursive: true });
  writeFileSync(join(rc, 'package.json'), '{"name":"remote-cockpit"}');
  s.config.save({ remoteCockpit: rc });
});
afterAll(() => s.clear());
const start = async (test: boolean) =>
  (
    await s.call<Recording>('POST', '/api/record/start', {
      mode: 'app',
      test,
      title: 'With the app',
    })
  ).body;

it('ends a test take of the game and the app by itself', async () => {
  await start(true);
  await until(() => s.recordings.now?.state === 'done');
  expect(s.recordings.testHealth()?.seconds).toBeGreaterThan(0.5);
});

it('hears Stop pressed while the recording is still starting, and keeps its library', async () => {
  const rec = await start(false);
  expect((await s.call('PUT', '/api/settings', { library: join(s.tmp, 'other') })).status).toBe(
    409,
  );
  await s.call('POST', '/api/record/stop', {});
  await until(() => s.recordings.now?.state === 'done');
  const v = await s.ready(rec.flight);
  expect(v.takes[0]?.hasApp).toBe(true);
}, 40_000);
