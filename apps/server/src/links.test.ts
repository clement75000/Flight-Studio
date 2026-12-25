import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppState } from '@flight-studio/core';
import { canTellAuth } from './claude';
import { holdOver, readSeen } from './links';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());

it('says only what the link has seen', () => {
  const now = 100_000;
  expect(readSeen(null, now)).toEqual({ simulator: 'unknown', camera: 'unknown' });
  expect(readSeen({ up: null, since: 0, heardAt: 0 }, now).simulator).toBe('unknown');
  expect(readSeen({ up: false, since: 0, heardAt: now }, now)).toEqual({
    simulator: 'down',
    camera: 'unknown',
  });
  expect(readSeen({ up: true, since: now - 1000, heardAt: 0 }, now).camera).toBe('unknown');
  expect(readSeen({ up: true, since: now - 9000, heardAt: 0 }, now).camera).toBe('silent');
  expect(readSeen({ up: true, since: 0, heardAt: now - 1000 }, now).camera).toBe('up');
});

it('keeps what was just known while the link changes hands, and not for long', () => {
  const up = { simulator: 'up', camera: 'up' } as const;
  const none = { simulator: 'unknown', camera: 'unknown' } as const;
  const down = { simulator: 'down', camera: 'unknown' } as const;
  expect(holdOver(none, up, 1000, 3000)).toEqual(up);
  expect(holdOver({ simulator: 'up', camera: 'unknown' }, up, 1000, 3000)).toEqual(up);
  expect(holdOver(down, up, 1000, 3000)).toEqual(down);
  expect(holdOver(none, up, 1000, 20_000)).toEqual(none);
});

it.each([
  ['2.1.358 (Claude Code)', true],
  ['2.1.41 (Claude Code)', true],
  ['2.2.0 (Claude Code)', true],
  ['3.0.0', true],
  ['2.1.40 (Claude Code)', false], // it would take "auth status" for a request
  ['1.9.99', false],
  ['', false],
])('knows whether %s can tell the sign-in', (version, can) => {
  expect(canTellAuth(version)).toBe(can);
});

it('follows the connections while a page is open, through a recording too', async () => {
  const seen = async () => (await s.call<AppState>('GET', '/api/state')).body.connections;
  await until(async () => {
    const c = await seen();
    return c.camera === 'up' && c.claude === 'signed-in';
  });
  expect(await seen()).toEqual({
    simulator: 'up',
    camera: 'up',
    claude: 'signed-in',
    remoteCockpit: 'unset',
    phone: { on: false, devices: 0, problem: '' },
  });
  await s.call('POST', '/api/record/start', { mode: 'game', title: 'Linked' });
  await until(() => s.director.seen);
  for (let i = 0; i < 15; i++) {
    expect(await seen()).toMatchObject({ simulator: 'up', camera: 'up' });
    await new Promise((r) => setTimeout(r, 100));
  }
  await s.call('POST', '/api/record/stop', {});
  await until(() => !s.recordings.on);
}, 60_000);

it('sees that Claude Code was signed out, and in again, when asked to look', async () => {
  process.env['FAKE_SIGNED_OUT'] = '1';
  try {
    await until(async () => {
      await s.call('POST', '/api/connections/check', {});
      return s.links.view.claude === 'signed-out';
    });
  } finally {
    delete process.env['FAKE_SIGNED_OUT'];
  }
  await until(async () => {
    await s.call('POST', '/api/connections/check', {});
    return s.links.view.claude === 'signed-in';
  });
}, 60_000);

it('lets go of the simulator when nobody looks', async () => {
  s.watched = false;
  await until(() => s.links.view.simulator === 'unknown');
  s.watched = true;
  await until(() => s.links.view.simulator === 'up');
}, 60_000);
