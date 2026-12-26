import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppState, Job, LiveState, Recording, RemoteView } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());

const lines = (f: string) =>
  readFileSync(f, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

it('plans the shots with Claude, and gives the plan and its cost to the next flight', async () => {
  const job = (await s.call<Job>('POST', '/api/plan', { text: 'Lisbon to Madeira at sunset' }))
    .body;
  await until(() => s.jobs.list.find((j) => j.id === job.id)?.state === 'done');
  await s.call('POST', '/api/plan/choose', { n: 0 });
  const { plan } = (await s.call<AppState>('GET', '/api/state')).body;
  // The fake also puts a cruise move at the gate: that one is left out.
  expect(plan?.beats.map((b) => [b.phase, b.title])).toEqual([
    ['Gate', 'Gate orbit'],
    ['Taxi', 'Nose gear'],
    ['Cruise', 'Side arc'],
  ]);
  expect(plan?.cost).toBe(0.25);

  await s.call('POST', '/api/director/mode', { mode: 'suggest' });
  const r = (
    await s.call<Recording>('POST', '/api/record/start', { mode: 'game', title: 'Directed' })
  ).body;
  expect((await s.call<AppState>('GET', '/api/state')).body.plan).toBeNull();
  const offer = await until(() => s.director.view?.offer);
  expect(offer).toMatchObject({ id: 'gate-orbit', planned: true });
  expect((await s.call('POST', '/api/director/play', { id: 'tail-chase' })).status).toBe(409);
  expect((await s.call('POST', '/api/director/play', { id: offer.id })).status).toBe(200);
  await until(() => s.director.view?.playing?.by === 'pilot');
  await s.call('POST', '/api/director/give-back', {});
  await until(() => s.director.view?.playing === null);

  // Auto waits for the brake on the taxiway, then plays once the autopilot flies.
  await s.call('POST', '/api/director/mode', { mode: 'auto' });
  expect(s.config.settings.director).toBe('auto');
  const log = join(s.config.library, r.flight, 'logs', `${r.take}.director.jsonl`);
  await until(() => lines(log).some((x) => x['by'] === 'auto'), 50_000);
  await until(() => s.director.view?.playing?.by === 'auto');
  await s.call('POST', '/api/director/mode', { mode: 'off' });
  await until(() => s.director.view?.playing === null);
  await s.call('POST', '/api/record/stop', {});
  await until(() => s.director.view === null);
  expect((await s.call('POST', '/api/director/another', {})).status).toBe(409);
  const v = await s.ready(r.flight);
  expect(v.spent.cost).toBe(0.25);
}, 100_000);

it('locks the pilot’s own shots into the cut, not the ones Auto played', async () => {
  const id = 'softened';
  const dir = join(s.config.library, id);
  for (const d of ['studio', 'logs']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'studio', 'flight.json'), '{"title":"Softened"}');
  writeFileSync(
    join(dir, 'marks.jsonl'),
    '{"step":"01-take","startMs":1000000,"gameStartMs":1000000}\n',
  );
  const shot = (preset: string, t0: number, keep = 'must') =>
    JSON.stringify({ t0, t1: t0 + 14, keep, kind: 'shot-director', what: preset, preset });
  const file = join(dir, 'logs', '01-take.shots.jsonl');
  writeFileSync(
    file,
    [
      shot('side-arc', 101),
      shot('side-arc', 300),
      shot('high-orbit', 400),
      shot('tail-chase', 500, 'pick'),
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'logs', '01-take.director.jsonl'),
    `{"at":1100000,"id":"side-arc","by":"auto"}\n{"at":1399500,"id":"high-orbit","by":"pilot"}\nnot json\n`,
  );
  await s.run(id, 'prepare');
  expect(lines(file).map((x) => x['keep'])).toEqual(['pick', 'must', 'must', 'pick']);
  expect(lines(file)[0]).toMatchObject({ preset: 'side-arc', kind: 'shot-director' });
});

it('lets a phone in by its code only, and shows it nothing but the recording', async () => {
  const HOST = '127.0.0.1:4481';
  const app: FastifyInstance = await s.remote.make();
  const ask = async (
    method: 'GET' | 'POST',
    url: string,
    o: { body?: object; cookie?: string; headers?: Record<string, string>; ip?: string } = {},
  ) =>
    app.inject({
      method,
      url,
      remoteAddress: o.ip ?? '127.0.0.1',
      headers: {
        host: HOST,
        origin: `http://${HOST}`,
        ...(o.cookie ? { cookie: o.cookie } : {}),
        ...o.headers,
      },
      ...(o.body ? { payload: o.body } : {}),
    });
  expect((await ask('GET', '/')).headers.location).toBe('/remote');
  expect((await ask('GET', '/remote')).body).toContain('Flight-Studio');
  expect((await ask('GET', '/settings')).statusCode).toBe(404);
  expect((await ask('GET', '/api/live')).statusCode).toBe(401);
  // However it is spelled: the router reads these as /api/live too.
  for (const url of ['/%61pi/live', '/api%2flive', '//api/live', '/api/live?x=/api/pair'])
    expect((await ask('GET', url)).statusCode, url).toBeGreaterThanOrEqual(401);
  expect(
    (await ask('POST', '/%61pi/director/mode', { body: { mode: 'auto' } })).statusCode,
  ).toBeGreaterThanOrEqual(401);
  expect((await ask('POST', '/api/record/stop', { body: {} })).statusCode).toBe(401);
  expect((await ask('GET', '/remote', { ip: '8.8.8.8' })).statusCode).toBe(403);
  expect((await ask('GET', '/remote', { headers: { host: 'evil.example' } })).statusCode).toBe(403);
  // The key of this computer is worth nothing here.
  expect(
    (await ask('GET', '/api/live', { cookie: `flight_studio=${s.config.key}` })).statusCode,
  ).toBe(401);

  expect((await ask('POST', '/api/pair', { body: { code: '123456' } })).statusCode).toBe(409);
  expect((await s.call('POST', '/api/remote/code', {})).status).toBe(409); // still off
  const settings = (remote: boolean) =>
    s.call('PUT', '/api/settings', { ...s.config.settings, remote });
  await settings(true);
  const view = (await s.call<RemoteView>('POST', '/api/remote/code', {})).body;
  expect(view).toMatchObject({ on: true, addresses: [`http://${HOST}`], problem: '' });
  const code = view.code?.text ?? '';
  const wrong = code === '000000' ? '000001' : '000000';
  for (let n = 0; n < 5; n++)
    expect((await ask('POST', '/api/pair', { body: { code: wrong } })).statusCode).toBe(422);
  // Five wrong ones end it, even for the right one.
  expect((await ask('POST', '/api/pair', { body: { code } })).statusCode).toBe(409);

  const fresh = (await s.call<RemoteView>('POST', '/api/remote/code', {})).body.code?.text ?? '';
  const other = await ask('POST', '/api/pair', {
    body: { code: fresh },
    headers: { origin: 'http://evil.example' },
  });
  expect(other.statusCode).toBe(403);
  const paired = await ask('POST', '/api/pair', {
    body: { code: fresh },
    headers: { 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' },
  });
  expect(paired.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
  const cookie = String(paired.headers['set-cookie']).split(';')[0] ?? '';
  expect((await ask('POST', '/api/pair', { body: { code: fresh } })).statusCode).toBe(409); // once
  const live = await ask('GET', '/api/live', { cookie });
  expect(Object.keys(live.json<LiveState>())).toEqual(['now', 'recording', 'director']);
  for (const url of [
    '/api/state',
    '/api/flights',
    '/api/flights/next/chats',
    '/api/settings',
    '/media/x/y.mp4',
  ])
    expect((await ask('GET', url, { cookie })).statusCode, url).toBe(404);
  expect((await ask('POST', '/api/open', { cookie, body: { path: 'C:/' } })).statusCode).toBe(404);

  const kept = readFileSync(join(s.config.data, 'devices.json'), 'utf8');
  expect(kept).not.toContain(cookie.split('=')[1]); // only its digest
  const device = (await s.call<RemoteView>('GET', '/api/remote')).body.devices[0];
  expect(device?.name).toBe('iPad');
  s.remote.forget(device?.id ?? '');
  expect((await ask('GET', '/api/live', { cookie })).statusCode).toBe(401);
  await settings(false);
  expect(s.remote.view().on).toBe(false);
  // Its port taken by another program: told, and nothing else breaks.
  const squatter = createServer().listen(4481, '127.0.0.1');
  await until(() => squatter.listening);
  expect((await settings(true)).status).toBe(200);
  expect(s.remote.view()).toMatchObject({ on: false });
  expect(s.remote.view().problem).toMatch(/could not be opened/);
  await new Promise((r) => squatter.close(r));
  await settings(false);
  await app.close();
}, 30_000);
