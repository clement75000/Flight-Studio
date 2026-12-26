import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Recording } from '@flight-studio/core';
import { killTree } from '@flight-studio/media';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());

it('keeps a take whose recorder was killed, and one the server did not see end', async () => {
  const rec = (
    await s.call<Recording>('POST', '/api/record/start', { mode: 'game', title: 'Killed' })
  ).body;
  // A busy PC writes its picture late, and there is nothing to keep before that. The recorder's own count won't
  // do: it includes the sound, which starts first.
  const game = join(s.config.library, rec.flight, 'video', '01-take', 'game.mkv');
  const size = () => statSync(game, { throwIfNoEntry: false })?.size ?? 0;
  await until(() => size() > 200_000 && Date.now() - rec.startedAt > 4000);
  killTree(s.recordings.now?.pid);
  await s.ready(rec.flight);
  expect(s.recordings.now?.state).toBe('failed');
  expect((await s.view(rec.flight)).takes[0]?.seconds).toBeGreaterThan(0.5);

  const second = (
    await s.call<Recording>('POST', '/api/record/start', { mode: 'game', title: 'Restarted' })
  ).body;
  await until(() => (s.recordings.now?.bytes ?? 0) > 200_000);
  await s.stop(); // the server goes away; the recording does not
  await s.start();
  expect(s.recordings.now).toMatchObject({ flight: second.flight, state: 'recording' });
  await s.call('POST', '/api/record/stop', {});
  await s.ready(second.flight);
}, 90_000);
