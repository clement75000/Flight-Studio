import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  landingSteps,
  shownFile,
  stillOf,
  type ChartsView,
  type Recording,
} from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
const unset = (...names: string[]) => {
  for (const n of names) Reflect.deleteProperty(process.env, n);
};
beforeAll(async () => {
  await s.start();
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=60'],
    ...['-f', 'lavfi', '-i', 'sine=duration=60', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  await s.ready(id);
}, 60_000);
beforeEach(() => {
  unset('FAKE_BLIND');
});
afterAll(async () => {
  unset('FAKE_BLIND');
  await s.clear();
});

/** The flight as it is just after landing: prepared, with all of its steps before it. */
const landed = () => {
  for (const f of [
    'edl.json',
    'studio/critique.json',
    'studio/proposal.json',
    'studio/charts.json',
  ])
    rmSync(join(s.flights.folder(id), f), { force: true });
  s.flights.setMeta(id, { landing: landingSteps('critic', true), held: '' });
  const before = s.jobs.list.map((j) => j.id);
  s.landing.resume();
  return () => s.jobs.list.filter((j) => !before.includes(j.id));
};
const done = async (jobs: ReturnType<typeof landed>) => {
  await until(async () => !s.jobs.working(id) && (await s.view(id)).critique, 40_000);
  return jobs()
    .map((j) => `${j.kind} ${j.state}`)
    .sort();
};

it('finds the charts first, so that the first cut has them', async () => {
  expect(await done(landed())).toEqual(['charts done', 'critic done', 'cut done']);
  const charts = (await s.call<ChartsView>('GET', `/api/flights/${id}/charts`)).body.list;
  const shown = ((await s.view(id)).cut?.clips ?? []).map((c) => stillOf(c)?.file).filter(Boolean);
  expect(shown.length).toBeGreaterThan(0);
  for (const f of shown) expect(charts.map(shownFile)).toContain(f);
}, 60_000);

it('makes the film all the same when no charts can be found', async () => {
  process.env['FAKE_BLIND'] = '1';
  expect(await done(landed())).toEqual(['charts failed', 'critic done', 'cut done']);
}, 60_000);

it('stops for good when the user stops the search', async () => {
  const jobs = landed();
  const job = await until(() => jobs().find((j) => j.kind === 'charts'));
  await s.call('POST', `/api/jobs/${job.id}/stop`, {});
  await until(() => !s.jobs.working(id));
  expect(s.flights.meta(id).landing).toEqual([]);
  expect((await s.view(id)).cut).toBeNull();
}, 40_000);

it('leaves the charts out after landing when Claude may not use the web', async () => {
  const { may } = s.config.settings;
  s.config.save({ landing: 'critic', charts: true });
  const list = async (web: 'on' | 'off') => {
    s.config.save({ may: { ...may, web } });
    s.landing.ended({ flight: id, state: 'done', test: false } as Recording);
    const { landing } = s.flights.meta(id);
    s.landing.forget(id);
    await until(() => !s.jobs.working(id));
    return landing;
  };
  expect(await list('off')).toEqual(['cut', 'critic']);
  expect(await list('on')).toEqual(['charts', 'cut', 'critic']);
}, 40_000);
