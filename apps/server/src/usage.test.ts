import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppState, Job, UsageReport, UsualCosts } from '@flight-studio/core';
import { TestServer, until } from './testing';
import { keepLimits } from './usage';

const s = new TestServer();
beforeAll(() => s.start());
afterAll(() => s.clear());
const report = async (period = 'all') =>
  (await s.call<UsageReport>('GET', `/api/usage?period=${period}`)).body;

it('knows nothing before the first request, then its split and the plan’s limits', async () => {
  expect(await report()).toMatchObject({ total: { requests: 0 }, limits: [] });
  const job = (await s.call<Job>('POST', '/api/plan', { text: '' })).body;
  await until(() => s.jobs.list.find((j) => j.id === job.id)?.state === 'done');
  const r = await report('today');
  expect(r.total).toEqual({
    requests: 1,
    tokens: 1160,
    cost: 0.25,
    split: { in: 10, out: 100, read: 1000, write: 50 },
    unsplit: 0,
  });
  expect(r.flights).toMatchObject([{ key: '', name: 'The next flight' }]);
  const limits = Object.fromEntries(r.limits.map((l) => [l.kind, l]));
  expect(limits['five_hour']).toMatchObject({ used: 0.42, status: 'allowed' });
  expect(limits['seven_day']).toMatchObject({ used: 0.81, status: 'allowed_warning' });
  expect(limits['overage']).toMatchObject({ used: null, status: 'rejected' });
  expect(limits['five_hour']?.resets).toBeGreaterThan(Date.now());
});

it('counts old and torn lines, and forgets a deleted flight', async () => {
  const dir = join(s.config.library, 'old', 'studio');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'flight.json'), '{"title":"Old"}');
  const line = (o: object) =>
    `${JSON.stringify({ what: 'Critic', model: 'm', tokens: 500, cost: 1, at: Date.now(), ...o })}\n`;
  const file = join(dir, 'spent.jsonl');
  writeFileSync(file, `${line({})}{"what":"Cri\nnot json\n`);
  let r = await report();
  expect(r.total).toMatchObject({ requests: 2, tokens: 1660, unsplit: 500 });
  expect((await s.view('old')).spent).toMatchObject({ requests: 1, cost: 1 });
  // Read again once it changed.
  appendFileSync(file, line({ cost: 3, at: Date.now() + 1 }));
  r = await report();
  expect(r.flights[0]).toMatchObject({ key: 'old', name: 'Old', cost: 4 });
  const usual = (await s.call<UsualCosts>('GET', '/api/usage/usual')).body;
  expect(usual.kinds['Critic']).toEqual({ cost: 2, times: 2 });
  rmSync(join(s.config.library, 'old'), { recursive: true });
  expect((await report()).total.requests).toBe(1);
});

it('warns for the month and never blocks', async () => {
  expect((await s.call('PUT', '/api/settings', { monthly: 0 })).status).toBe(422);
  expect((await s.call('PUT', '/api/settings', { monthly: 1 })).status).toBe(200);
  const dir = join(s.config.data, 'next', 'studio');
  appendFileSync(
    join(dir, 'spent.jsonl'),
    `${JSON.stringify({ what: 'Shot plan', model: 'm', tokens: 5, cost: 30, at: Date.now() })}\n`,
  );
  expect((await report()).month).toEqual({ cost: 30.25, warnAt: 1 });
  const { id } = (await s.call<Job>('POST', '/api/plan', { text: '' })).body;
  await until(() => s.jobs.list.find((j) => j.id === id)?.state === 'done');
  expect((await s.call<AppState>('GET', '/api/state')).body.plan).not.toBeNull();
});

it('keeps the last thing said of each limit, whatever the file holds', () => {
  const file = join(s.config.data, 'limits.json');
  const event = (rateLimitType: string, utilization: number) => ({
    type: 'rate_limit_event',
    rate_limit_info: { rateLimitType, utilization },
  });
  writeFileSync(file, 'torn');
  keepLimits(s.config.data, event('five_hour', 0.1));
  keepLimits(s.config.data, event('seven_day', 0.2));
  keepLimits(s.config.data, event('five_hour', 0.3));
  keepLimits(s.config.data, { type: 'rate_limit_event', rate_limit_info: 'new shape' });
  const kept = JSON.parse(readFileSync(file, 'utf8')) as { kind: string; used: number }[];
  expect(kept.map((l) => [l.kind, l.used])).toEqual([
    ['five_hour', 0.3],
    ['seven_day', 0.2],
  ]);
  // A folder that can't be written must not end the request.
  expect(() => {
    keepLimits(join(s.tmp, 'nowhere'), event('five_hour', 0.5));
  }).not.toThrow();
});

it('looks at one part, in the order asked', async () => {
  const get = async (q: string) => (await s.call<UsageReport>('GET', `/api/usage?${q}`)).body;
  const next = await get('period=all&flight=&kind=Shot+plan&sort=costliest');
  expect(next).toMatchObject({ title: 'The next flight', sort: 'costliest' });
  expect(next.total.requests).toBeGreaterThan(1);
  expect(next.requests[0]?.cost).toBe(30);
  expect((await get('period=all&model=none')).total.requests).toBe(0);
  expect((await s.call('GET', '/api/usage?sort=name')).status).toBe(422);
});

it('refuses a period it does not know', async () => {
  expect((await s.call('GET', '/api/usage?period=year')).status).toBe(422);
  expect((await s.call('GET', '/api/usage', undefined, { cookie: '' })).status).toBe(401);
});
