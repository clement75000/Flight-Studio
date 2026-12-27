import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { ChartFoxView, Viewing } from '@flight-studio/core';
import { TestServer, until } from './testing';

/** Stands in for ChartFox: its sign-in, its renewals, and an airport's list. */
const fox = {
  server: null as Server | null,
  challenge: '',
  code: 'the-code',
  refresh: 'r1',
  access: 'a1',
  withdrawn: false,
  official: true,
  asked: [] as string[],
};
const chart = (id: number, name: string, type: number) => ({ id, name, code: null, type });
const s = new TestServer();
let id = '';
const file = () => join(s.config.data, 'chartfox.json');
const view = async () => (await s.call<ChartFoxView>('GET', '/api/chartfox')).body;
const viewing = async () => (await s.call<Viewing>('GET', `/api/flights/${id}/chartfox`)).body;
const connect = async () => {
  const v = (await s.call<ChartFoxView>('POST', '/api/chartfox/connect', {})).body;
  const u = new URL(v.address);
  fox.challenge = u.searchParams.get('code_challenge') ?? '';
  return {
    v,
    back: u.searchParams.get('redirect_uri') ?? '',
    state: u.searchParams.get('state') ?? '',
  };
};
const signIn = async () => {
  const { back, state } = await connect();
  await fetch(`${back}?code=${fox.code}&state=${state}`);
};
const free = async () => {
  const n = createServer();
  await new Promise<void>((r) => n.listen(0, '127.0.0.1', r));
  const { port } = n.address() as AddressInfo;
  await new Promise((r) => n.close(r));
  return port;
};

beforeAll(async () => {
  fox.server = createServer((q, r) => {
    void (async () => {
      const url = new URL(q.url ?? '/', 'http://x');
      fox.asked.push(url.pathname);
      const json = (o: unknown, status = 200) =>
        r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o));
      if (url.pathname === '/oauth/token') {
        let body = '';
        for await (const d of q) body += String(d);
        const b = new URLSearchParams(body);
        const proof = createHash('sha256')
          .update(b.get('code_verifier') ?? '')
          .digest('base64url');
        const ok =
          b.get('grant_type') === 'refresh_token'
            ? !fox.withdrawn && b.get('refresh_token') === fox.refresh
            : b.get('code') === fox.code && proof === fox.challenge;
        json(
          ok ? { access_token: fox.access, refresh_token: fox.refresh, expires_in: 900 } : {},
          ok ? 200 : 400,
        );
        return;
      }
      if (q.headers.authorization !== `Bearer ${fox.access}`) json({}, 401);
      else if (url.pathname === '/v2/user') json({ full_name: 'A Pilot' });
      else if (url.pathname.startsWith('/v2/airports/LPMA'))
        json(
          url.searchParams.get('page') === '1'
            ? { data: [chart(1, 'AERODROME CHART', 3)], meta: { last_page: 2 } }
            : {
                data: [chart(2, 'RNP Z RWY 05', 6), chart(3, 'RNP Z RWY 23', 6)],
                meta: { last_page: 2 },
              },
        );
      else if (url.pathname.startsWith('/v2/airports/')) json({ data: [], meta: { last_page: 1 } });
      else
        json({
          source_url: fox.official ? 'https://ais.example/chart.pdf?key=PUBLISHERS-KEY' : null,
          files: [{ url: 'https://cdn.example/chart.pdf' }],
        });
    })();
  });
  await new Promise<void>((r) => fox.server?.listen(0, '127.0.0.1', r));
  await s.start();
  Object.assign(process.env, {
    FS_CHARTFOX: `http://127.0.0.1:${(fox.server.address() as AddressInfo).port}`,
    FS_CHARTFOX_PORT: String(await free()),
    CHARTFOX_CLIENT_ID: 'flight-studio-test',
  });
  id = s.flights.create('Lisbon to Madeira');
  await s.call('PUT', `/api/flights/${id}/charts`, {
    flown: { from: { icao: 'LPPT' }, to: { icao: 'LPMA', runway: '05' }, approach: 'RNP Z' },
  });
}, 30_000);
beforeEach(() => {
  Object.assign(fox, { withdrawn: false, access: 'a1', refresh: 'r1', official: true, asked: [] });
});
afterAll(async () => {
  for (const n of ['FS_CHARTFOX', 'FS_CHARTFOX_PORT', 'CHARTFOX_CLIENT_ID', 'FAKE_LOG'])
    Reflect.deleteProperty(process.env, n);
  fox.server?.close();
  await s.clear();
});

it('is off without an account, and can’t sign in without a name of its own', async () => {
  expect(await view()).toMatchObject({ state: 'off', name: '' });
  expect(await viewing()).toEqual({ connected: false, charts: [] });
  process.env['CHARTFOX_CLIENT_ID'] = '';
  expect((await view()).state).toBe('unable');
  expect((await s.call('POST', '/api/chartfox/connect', {})).status).toBe(409);
  process.env['CHARTFOX_CLIENT_ID'] = 'flight-studio-test';
  expect(fox.asked).toEqual([]);
});

it('takes no answer but the one it waits for, and that one once', async () => {
  const { v, back, state } = await connect();
  expect(v.state).toBe('waiting');
  expect((await fetch(`${back}?code=${fox.code}&state=forged`)).status).toBe(400);
  expect((await fetch(back)).status).toBe(400);
  expect((await view()).state).toBe('waiting');
  expect((await fetch(`${back}?code=${fox.code}&state=${state}`)).status).toBe(200);
  expect(await view()).toMatchObject({ state: 'on', name: 'A Pilot', address: '' });
  // Nobody listens there any more.
  await expect(fetch(`${back}?code=${fox.code}&state=${state}`)).rejects.toThrow();
});

it('stays out when the user refuses, or the proof is wrong', async () => {
  await s.call('DELETE', '/api/chartfox');
  const refused = await connect();
  await fetch(`${refused.back}?error=access_denied&state=${refused.state}`);
  await until(async () => (await view()).state === 'off');
  expect((await view()).problem).toContain('did not allow');
  const stolen = await connect();
  fox.challenge = 'another';
  await fetch(`${stolen.back}?code=${fox.code}&state=${stolen.state}`);
  expect(await view()).toMatchObject({
    state: 'off',
    problem: expect.stringContaining('400') as string,
  });
});

it('lists the charts of the flight, once a day', async () => {
  await signIn();
  const v = await viewing();
  expect(v.charts.map((c) => [c.kind, c.name])).toEqual([
    ['approach', 'RNP Z RWY 05'],
    ['arrival-ground', 'AERODROME CHART'],
  ]);
  const { length } = fox.asked;
  await viewing();
  expect(fox.asked).toHaveLength(length);
});

it('shows a chart from outside the flight, and the film can’t use it', async () => {
  const r = await s.app.inject({ url: '/api/chartfox/chart/2', headers: s.headers });
  expect([r.statusCode, r.headers['content-type']]).toEqual([200, 'image/png']);
  expect(existsSync(join(s.flights.folder(id), 'assets'))).toBe(false);
  for (const bad of ['..%2f..%2fkey', '2%2f..', 'x'.repeat(60)])
    expect((await s.call('GET', `/api/chartfox/chart/${bad}`)).status).toBe(404);
  const cut = {
    intro: { seg: 'a', in: 0, out: 2, title: 'A' },
    clips: [
      {
        ...{ seg: 'a', in: 0, out: 9 },
        still: { file: join(s.config.data, 'chartfox', 'assets', 'plain', 'c-2.png') },
      },
    ],
    outro: { seg: 'a', in: 0, out: 2, title: 'B' },
  };
  const put = await s.call('PUT', `/api/flights/${id}/cut`, { cut, revision: '' });
  expect(put.status).toBe(422);
});

it('hands the publisher’s link on, and writes it nowhere', async () => {
  const { flown } = s.studio.charts.kept(id);
  const links = await s.chartFox.official(flown, ['approach'], new AbortController().signal);
  expect(links).toEqual([
    {
      kind: 'approach',
      title: 'LPMA: Approach',
      url: 'https://ais.example/chart.pdf?key=PUBLISHERS-KEY',
    },
  ]);
  fox.official = false;
  expect(await s.chartFox.official(flown, ['approach'], new AbortController().signal)).toEqual([]);
  expect(readFileSync(join(s.config.data, 'chartfox', 'LPMA.json'), 'utf8')).not.toContain('KEY');
});

it('renews by itself, and says so when ChartFox signed it out', async () => {
  const old = () => {
    const k = JSON.parse(readFileSync(file(), 'utf8')) as object;
    writeFileSync(file(), JSON.stringify({ ...k, until: 0 }));
  };
  old();
  fox.access = 'a2';
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(200);
  expect(readFileSync(file(), 'utf8')).toContain('a2');
  expect((await view()).name).toBe('A Pilot');
  old();
  fox.withdrawn = true;
  expect((await s.call('GET', '/api/chartfox/chart/3')).status).toBe(409);
  expect(await view()).toMatchObject({
    state: 'off',
    problem: 'ChartFox signed this PC out. Connect it again.',
  });
  expect(existsSync(join(s.config.data, 'chartfox'))).toBe(false);
});

it('forgets everything when it is disconnected', async () => {
  await signIn();
  await viewing();
  expect(existsSync(join(s.config.data, 'chartfox', 'LPMA.json'))).toBe(true);
  expect((await s.call<ChartFoxView>('DELETE', '/api/chartfox')).body.state).toBe('off');
  expect([existsSync(file()), existsSync(join(s.config.data, 'chartfox'))]).toEqual([false, false]);
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(409);
});
