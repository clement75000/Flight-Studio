import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppState, Job, Recording, RemoteView } from '@flight-studio/core';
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

it('lets a device in by its code only, and gives it the app without what belongs to the PC', async () => {
  const HOST = '127.0.0.2:4481';
  const app: FastifyInstance = await s.remote.make();
  const ask = async (
    method: 'GET' | 'POST' | 'PUT',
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
  expect((await ask('GET', '/remote')).headers.location).toBe('/');
  for (const url of ['/', '/settings']) expect((await ask('GET', url)).body).toContain('Flight');
  const stranger = await ask('GET', '/api/state');
  expect(stranger.statusCode).toBe(401);
  expect(stranger.json()).toMatchObject({ pair: true });
  for (const url of ['/api/flights', '/api/events', '/api/usage', '/api/storage', '/media/x/y.mp4'])
    expect((await ask('GET', url)).statusCode, url).toBe(401);
  // However it is spelled: the router reads these as /api/state too.
  for (const url of ['/%61pi/state', '/api%2fstate', '/api/state?x=/api/pair'])
    expect((await ask('GET', url)).statusCode, url).toBeGreaterThanOrEqual(401);
  // The open post of a kit is in the address by its file: still a page. A missing file is not one.
  expect((await ask('GET', '/flight/x/publish?post=youtube.md')).body).toContain('Flight');
  expect((await ask('GET', '/gone.js?v=1')).statusCode).toBe(404);
  // Not a route: the empty page, without data.
  expect((await ask('GET', '//api/state')).body).toBe('<title>Flight-Studio</title>');
  expect(
    (await ask('POST', '/%61pi/director/mode', { body: { mode: 'auto' } })).statusCode,
  ).toBeGreaterThanOrEqual(401);
  expect((await ask('POST', '/api/record/stop', { body: {} })).statusCode).toBe(401);
  expect((await ask('GET', '/', { ip: '8.8.8.8' })).statusCode).toBe(403);
  expect((await ask('GET', '/', { headers: { host: 'evil.example' } })).statusCode).toBe(403);
  // The key of this computer is worth nothing here.
  expect(
    (await ask('GET', '/api/state', { cookie: `flight_studio=${s.config.key}` })).statusCode,
  ).toBe(401);

  expect((await ask('POST', '/api/pair', { body: { code: '123456' } })).statusCode).toBe(409);
  expect((await s.call('POST', '/api/remote/code', {})).status).toBe(409); // still off
  const settings = (remote: boolean) =>
    s.call('PUT', '/api/settings', { ...s.config.settings, remote });
  // The main server has the same port on 127.0.0.1, and both answer.
  const main = createServer().listen(4481, '127.0.0.1');
  await until(() => main.listening);
  await settings(true);
  expect((await fetch(`http://${HOST}/api/state`)).status).toBe(401);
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
  const state = (await ask('GET', '/api/state', { cookie })).json<AppState>();
  expect(state).toMatchObject({ onPc: false, version: 'test' });
  expect((await s.call<AppState>('GET', '/api/state')).body.onPc).toBe(true);
  for (const url of ['/api/flights', '/api/usage', '/api/storage'])
    expect((await ask('GET', url, { cookie })).statusCode, url).toBe(200);
  // It saves files of a flight, also in a browser that asks for the size first and sends no origin with it.
  const flown = s.flights.create('To the phone');
  writeFileSync(join(s.flights.folder(flown), 'final.mp4'), 'film');
  const film = `/media/${flown}/final.mp4?download`;
  for (const method of ['GET', 'HEAD'] as const) {
    const got = await app.inject({ method, url: film, headers: { host: HOST, cookie } });
    expect([got.statusCode, got.headers['content-disposition']], method).toEqual([
      200,
      'attachment; filename=final.mp4',
    ]);
    const unknown = await app.inject({ method, url: film, headers: { host: HOST } });
    expect(unknown.statusCode, method).toBe(401);
  }
  // It can't let others in, open windows on the PC, or move its folders.
  for (const [method, url] of [
    ['GET', '/api/remote'],
    ['POST', '/api/remote/code'],
    ['DELETE', '/api/remote/:id'],
    ['POST', '/api/flights/:id/reveal'],
  ] as const)
    expect(app.hasRoute({ method, url }), url).toBe(false);
  const put = async (body: object) =>
    (await ask('PUT', '/api/settings', { cookie, body })).statusCode;
  for (const body of [{ library: s.tmp }, { remoteCockpit: s.tmp }, { remote: false }])
    expect(await put(body)).toBe(403);
  // Nor make it sign in to another computer, which looking at a path there does. No such computer is asked here.
  const look = async (url: string, path: string) =>
    (await ask('POST', url, { cookie, body: { path, takes: ['a'] } })).statusCode;
  const away = '\\\\nas.invalid\\films';
  for (const url of ['/api/inspect', '/api/open', '/api/storage/opening'])
    expect(await look(url, away), url).toBe(403);
  for (const path of [
    '//nas.invalid/films',
    ` "${away}" `,
    '\\/nas.invalid/films',
    '\\\\?\\UNC\\nas.invalid\\films',
  ])
    expect(await look('/api/inspect', path), path).toBe(403);
  expect(await look('/api/inspect', join(s.tmp, 'nothing'))).toBe(404);
  // The form sends its folders along, unchanged.
  expect(await put({ library: s.config.settings.library, monitor: 1 })).toBe(200);
  expect(s.config.settings.monitor).toBe(1);

  const kept = readFileSync(join(s.config.data, 'devices.json'), 'utf8');
  expect(kept).not.toContain(cookie.split('=')[1]); // only its digest
  const device = (await s.call<RemoteView>('GET', '/api/remote')).body.devices[0];
  expect(device?.name).toBe('iPad');
  // Two that are paired must be told apart when one is removed.
  for (const [agent, name] of [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows computer'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mac or iPad'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'Computer or tablet'],
  ] as const) {
    s.remote.newCode();
    const headers = { 'user-agent': agent };
    await ask('POST', '/api/pair', { body: { code: s.remote.view().code?.text }, headers });
    expect(s.remote.view().devices.at(-1)?.name).toBe(name);
  }
  s.remote.forget(device?.id ?? '');
  expect((await ask('GET', '/api/state', { cookie })).statusCode).toBe(401);
  await settings(false);
  expect(s.remote.view().on).toBe(false);
  await expect(fetch(`http://${HOST}/`)).rejects.toThrow();
  await new Promise((r) => main.close(r));
  // Its port taken by another program: told, and nothing else breaks.
  const squatter = createServer().listen(4481, '127.0.0.2');
  await until(() => squatter.listening);
  expect((await settings(true)).status).toBe(200);
  expect(s.remote.view()).toMatchObject({ on: false });
  expect(s.remote.view().problem).toMatch(/could not be opened: another program/);
  await new Promise((r) => squatter.close(r));
  await s.remote.apply(); // as it does every few seconds
  expect(s.remote.view()).toMatchObject({ on: true, addresses: [`http://${HOST}`], problem: '' });
  await settings(false);
  await app.close();
}, 30_000);
