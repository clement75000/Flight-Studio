import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { writeWhole } from './config';
import { TestServer } from './testing';

const root = resolve(import.meta.dirname, '../../..');
const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());
interface View {
  on: boolean;
  port: number;
  error: string | null;
  code: { digits: string; until: number } | null;
  devices: { id: string; at: number }[];
}
const ask = (method: 'GET' | 'POST' | 'PUT', body?: object) =>
  s.call<View>(method, '/api/hangar', body);

it('prints the address the way hangar.json looks for it', () => {
  const { run } = JSON.parse(readFileSync(join(root, 'hangar.json'), 'utf8')) as {
    run: { ready: { output: string } };
  };
  const main = readFileSync(join(root, 'apps/server/src/main.ts'), 'utf8');
  const line = /console\.log\(`(.* is running\. .*)`\)/.exec(main)?.[1] ?? '';
  const said = line
    .replace('${version}', '0.1.0')
    .replace('${address}', 'http://127.0.0.1:4480/?key=abc');
  expect(new RegExp(run.ready.output).exec(said)?.[1]).toBe('http://127.0.0.1:4480/?key=abc');
});

it('lets Hangar turn devices on, show a code and remove them', async () => {
  expect((await ask('GET')).body).toMatchObject({ on: false, code: null, devices: [] });
  expect((await ask('POST', { code: true })).status).toBe(409);
  expect((await ask('PUT', { on: true })).body).toMatchObject({ on: true, error: null });

  const { code } = (await ask('POST', { code: true })).body;
  expect(code?.digits).toMatch(/^\d{6}$/);
  // In seconds: ten minutes from now.
  expect((code?.until ?? 0) - Date.now() / 1000).toBeGreaterThan(500);
  expect((code?.until ?? 0) - Date.now() / 1000).toBeLessThan(601);

  const device = (id: string) => ({ id, name: 'iPad', at: 1_798_220_000_000, hash: 'secret' });
  writeWhole(
    join(s.config.data, 'devices.json'),
    JSON.stringify([device('a'), device('b'), device('c')]),
  );
  const { body } = await ask('GET');
  expect(body.devices[0]).toEqual({ id: 'a', name: 'iPad', at: 1_798_220_000 });
  expect((await ask('POST', { remove: 'a' })).body.devices.map((d) => d.id)).toEqual(['b', 'c']);
  expect((await ask('POST', { remove: 'all' })).body.devices).toEqual([]);
  expect((await ask('PUT', { on: false })).body.on).toBe(false);
});

it('answers only this computer, signed in, from its own page', async () => {
  const denied = async (headers: Record<string, string>) =>
    (await s.call('PUT', '/api/hangar', { on: true }, headers)).status;
  expect(await denied({ cookie: '' })).toBe(401);
  expect(await denied({ origin: 'http://elsewhere.test' })).toBe(403);
  expect(await denied({ host: '192.168.1.20:4480' })).toBe(403);
  expect((await ask('GET')).body.on).toBe(false);
});
