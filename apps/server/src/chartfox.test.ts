import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { ChartFoxView, Viewing } from '@flight-studio/core';
import { ChartFox } from './chartfox';
import { appRoutes, base, Events } from './http';
import { TestServer, until } from './testing';
import { pretendVault, VaultFailed, type Vault } from './vault';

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
  clients: [] as (string | null)[],
  secrets: [] as (string | null)[],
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
/** What the stored sign-in holds, once it is opened. */
const kept = async () => {
  const { sealed } = JSON.parse(readFileSync(file(), 'utf8')) as { sealed: string };
  return (await pretendVault.open(sealed)) ?? '';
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
        fox.clients.push(b.get('client_id'));
        fox.secrets.push(b.get('client_secret'));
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
            ? { current_page: 1, data: [chart(1, 'AERODROME CHART', 3)], last_page: 2, total: 3 }
            : {
                current_page: 2,
                data: [chart(2, 'RNP Z RWY 05', 6), chart(3, 'RNP Z RWY 23', 6)],
                last_page: 2,
                total: 3,
              },
        );
      else if (url.pathname.startsWith('/v2/airports/')) json({ data: [], last_page: 1 });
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
  Object.assign(fox, {
    withdrawn: false,
    access: 'a1',
    refresh: 'r1',
    official: true,
    asked: [],
    clients: [],
    secrets: [],
  });
});
afterAll(async () => {
  for (const n of ['FS_CHARTFOX', 'FS_CHARTFOX_PORT', 'CHARTFOX_CLIENT_ID', 'FAKE_LOG'])
    Reflect.deleteProperty(process.env, n);
  fox.server?.close();
  await s.clear();
});

it('is off without an account, and can’t sign in without a client ID', async () => {
  expect(await view()).toMatchObject({ state: 'off', name: '' });
  expect(await viewing()).toEqual({ connected: false, charts: [] });
  process.env['CHARTFOX_CLIENT_ID'] = '';
  expect(await view()).toMatchObject({ state: 'no-client', ownClient: false });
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
  age();
  fox.access = 'a2';
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(200);
  expect(await kept()).toContain('a2');
  expect((await view()).name).toBe('A Pilot');
  age();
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

const OWN = 'my-own-client-id';
const SECRET = 'my-own-client-secret';
const useOwn = (client: string, secret?: string) =>
  s.call<ChartFoxView>('PUT', '/api/chartfox/client', { client, secret });
/** Makes the sign-in too old, so that the next question renews it. */
const age = () => {
  const k = JSON.parse(readFileSync(file(), 'utf8')) as object;
  writeFileSync(file(), JSON.stringify({ ...k, until: 0 }));
};

it('takes a client ID once, and uses it for everything it asks', async () => {
  process.env['CHARTFOX_CLIENT_ID'] = '';
  for (const bad of ['', '  ', 'two words', 'x'.repeat(201), 'é'])
    expect((await useOwn(bad)).status).toBe(422);
  expect((await view()).state).toBe('no-client');
  const r = await useOwn(` ${OWN}\n`);
  expect(r.body).toMatchObject({ state: 'off', ownClient: true, ownSecret: false });
  const { v, back, state } = await connect();
  expect(new URL(v.address).searchParams.get('client_id')).toBe(OWN);
  expect(back).toBe(v.returnsTo);
  await fetch(`${back}?code=${fox.code}&state=${state}`);
  age();
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(200);
  expect(fox.clients).toEqual([OWN, OWN]);
  // It has no secret, so none is sent: not even an empty one.
  expect(fox.secrets).toEqual([null, null]);
});

it('sends the client secret when there is one, to sign in and to renew, but never to the browser', async () => {
  for (const bad of ['two words', 'x'.repeat(201), 'é']) {
    const r = await s.call<{ error: string }>('PUT', '/api/chartfox/client', {
      client: OWN,
      secret: bad,
    });
    expect([r.status, r.body.error]).toEqual([422, expect.stringContaining('client secret')]);
  }
  expect((await useOwn(OWN, ` ${SECRET}\n`)).body).toMatchObject({
    ownClient: true,
    ownSecret: true,
  });
  const { v, back, state } = await connect();
  expect(v.address).not.toContain(SECRET);
  await fetch(`${back}?code=${fox.code}&state=${state}`);
  age();
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(200);
  expect(fox.clients).toEqual([OWN, OWN]);
  expect(fox.secrets).toEqual([SECRET, SECRET]);
  // One entered without a secret doesn't keep the secret of the one before it.
  expect((await useOwn(OWN)).body.ownSecret).toBe(false);
  await signIn();
  expect(fox.secrets.at(-1)).toBe(null);
});

it('says to enter the client secret when ChartFox refuses an ID without one', async () => {
  const refused = async () => {
    const { back, state } = await connect();
    await fetch(`${back}?code=wrong&state=${state}`);
    return (await view()).problem;
  };
  await useOwn(OWN);
  expect(await refused()).toContain('If it has a client secret, enter that too.');
  await useOwn(OWN, SECRET);
  expect(await refused()).toContain('Check the client ID, the client secret and');
});

it('still reads the client ID and the sign-in that version 0.1.6 stored', async () => {
  // The second is a number to JSON, and still a client ID.
  for (const old of ['an-older-client-id', '12345']) {
    await s.call('DELETE', '/api/chartfox');
    const sealed = await pretendVault.seal(old);
    writeFileSync(join(s.config.data, 'chartfox-app.json'), JSON.stringify({ sealed }));
    expect(await view()).toMatchObject({ state: 'off', ownClient: true, ownSecret: false });
    await signIn();
    expect([fox.clients.at(-1), fox.secrets.at(-1)]).toEqual([old, null]);
  }
  const keys = JSON.stringify({ access: 'a0', refresh: fox.refresh, client: 'an-older-client-id' });
  writeFileSync(
    file(),
    JSON.stringify({ name: 'A Pilot', until: 0, sealed: await pretendVault.seal(keys) }),
  );
  expect((await s.call('GET', '/api/chartfox/chart/1')).status).toBe(200);
  expect([fox.clients.at(-1), fox.secrets.at(-1)]).toEqual(['an-older-client-id', null]);
});

it('writes and tells neither the client ID, its secret nor the keys', async () => {
  Object.assign(fox, { access: 'secret-access', refresh: 'secret-refresh' });
  await useOwn(OWN, SECRET);
  await signIn();
  await viewing();
  const secret = /my-own-client|secret-access|secret-refresh/;
  expect(await kept()).toMatch(secret);
  for (const f of readdirSync(s.config.data, { recursive: true, withFileTypes: true }))
    if (f.isFile()) expect(readFileSync(join(f.parentPath, f.name), 'latin1')).not.toMatch(secret);
  expect(JSON.stringify([await view(), await viewing()])).not.toMatch(secret);
});

it('keeps the client ID when it disconnects, and signs out when that changes', async () => {
  await s.call('DELETE', '/api/chartfox');
  expect(await view()).toMatchObject({ state: 'off', ownClient: true });
  await signIn();
  expect((await view()).state).toBe('on');
  expect((await useOwn('another')).body).toMatchObject({ state: 'off', ownClient: true });
  expect(existsSync(file())).toBe(false);
  await signIn();
  const gone = await s.call<ChartFoxView>('DELETE', '/api/chartfox/client');
  expect(gone.body).toMatchObject({ state: 'no-client', ownClient: false, ownSecret: false });
  expect(existsSync(file())).toBe(false);
  expect(existsSync(join(s.config.data, 'chartfox-app.json'))).toBe(false);
  process.env['CHARTFOX_CLIENT_ID'] = 'flight-studio-test';
});

it('lets a paired device do all of it, with nobody at the PC', async () => {
  const door = base();
  await appRoutes(door, s.parts, new Events(), false);
  const ask = async (method: 'PUT' | 'POST' | 'DELETE', url: string, payload = {}) => {
    const r = await door.inject({ method, url: `/api/chartfox${url}`, payload });
    return { status: r.statusCode, body: r.json<ChartFoxView & { error?: string }>() };
  };
  const paste = (address: string) => ask('POST', '/answer', { address });
  const begin = async () => {
    const u = new URL((await ask('POST', '/connect')).body.address);
    fox.challenge = u.searchParams.get('code_challenge') ?? '';
    return { page: u.href, state: u.searchParams.get('state') ?? '' };
  };
  expect((await ask('PUT', '/client', { client: OWN, secret: SECRET })).body).toMatchObject({
    ownClient: true,
    ownSecret: true,
  });
  expect((await paste('http://127.0.0.1:4485/chartfox?code=x&state=y')).status).toBe(409);

  const { page, state } = await begin();
  const back = (await view()).returnsTo;
  // The page it signs in on has the same state in its address, but is no answer.
  for (const wrong of ['', 'hello', page, back, `${back}?code=${fox.code}&state=forged`])
    expect((await paste(wrong)).status).toBe(422);
  expect((await view()).state).toBe('waiting');
  const right = `${back}?code=${fox.code}&state=${state}`;
  // Pasted with a space, and without its beginning, as some browsers copy it.
  expect((await paste(` ${right.replace('http://', '')}\n`)).body).toMatchObject({
    state: 'on',
    name: 'A Pilot',
    address: '',
  });
  expect((await paste(right)).status).toBe(409);

  expect((await ask('DELETE', '')).body).toMatchObject({ state: 'off', ownClient: true });
  const again = await begin();
  const no = await paste(`${back}?error=access_denied&state=${again.state}`);
  expect(no.body).toMatchObject({ state: 'off' });
  expect(no.body.problem).toContain('did not allow');
  expect((await ask('DELETE', '/client')).body.ownClient).toBe(false);
  await door.close();
});

it('opens a page on the PC only when it was asked for there', async () => {
  const opened: string[] = [];
  const f = new ChartFox(
    s.config,
    () => {},
    (url) => opened.push(url),
  );
  await f.connect(false);
  expect(opened).toEqual([]);
  const { address } = await f.connect();
  expect(opened).toEqual([address]);
  f.end();
});

/** ChartFox over the same folder, with another vault. */
const withVault = (vault: Partial<Vault>) =>
  new ChartFox(
    s.config,
    () => {},
    () => {},
    { ...pretendVault, ...vault },
  );
const answer = async (v: ChartFoxView) => {
  const u = new URL(v.address);
  fox.challenge = u.searchParams.get('code_challenge') ?? '';
  return fetch(`${v.returnsTo}?code=${fox.code}&state=${u.searchParams.get('state') ?? ''}`);
};

it('stores nothing when Windows can’t protect it', async () => {
  const f = withVault({ seal: () => Promise.reject(new VaultFailed()) });
  await expect(f.useClient(OWN)).rejects.toThrow(VaultFailed);
  await answer(await f.connect());
  expect(f.view()).toMatchObject({ state: 'off', ownClient: false });
  expect(f.view().problem).toContain('Windows could not protect');
  expect(existsSync(file())).toBe(false);
});

it('stays out when it is cancelled while the sign-in is being stored', async () => {
  let sealing = false;
  let go = () => {};
  const f = withVault({
    seal: async (text) => {
      sealing = true;
      await new Promise<void>((r) => (go = r));
      return pretendVault.seal(text);
    },
  });
  const page = answer(await f.connect());
  await until(() => sealing);
  expect(f.view().state).toBe('waiting');
  f.disconnect();
  go();
  await page;
  expect(f.view()).toMatchObject({ state: 'off', problem: '' });
  expect(existsSync(file())).toBe(false);
});

it('asks again for what was stored elsewhere, and keeps it when Windows only failed', async () => {
  await useOwn(OWN);
  await signIn();
  const { flown } = s.studio.charts.kept(id);
  await s.call('GET', `/api/flights/${id}/chartfox`);
  const failing = withVault({ open: () => Promise.reject(new VaultFailed()) });
  await expect(failing.picture('9')).rejects.toThrow(VaultFailed);
  expect(existsSync(file())).toBe(true);
  const elsewhere = withVault({ open: () => Promise.resolve(null) });
  await expect(elsewhere.picture('9')).rejects.toThrow('another PC');
  expect((await elsewhere.viewing(flown)).connected).toBe(false);
  expect(existsSync(file())).toBe(false);
  await expect(elsewhere.connect()).rejects.toThrow('Enter it again');
  expect(elsewhere.view().ownClient).toBe(false);
});
