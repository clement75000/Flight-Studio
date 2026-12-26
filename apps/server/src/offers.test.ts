import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppState, ChatSummary, Job, Kit } from '@flight-studio/core';
import { findFfmpeg } from '@flight-studio/media';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
const log = () => join(s.tmp, 'asked.jsonl');
const asked = () =>
  readFileSync(log(), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { args: string[]; text: string });
const idle = () => until(() => !s.jobs.running && !s.jobs.working(id));
const ideas = async (step: string, text = '') => {
  const r = await s.call<Job>('POST', `/api/flights/${id}/ideas/${step}`, { text });
  if (r.status === 200) await idle();
  return r;
};
const titles = async (step: 'story' | 'change' | 'publish') =>
  (await s.view(id)).ideas[step]?.map((i) => i.title) ?? [];

beforeAll(async () => {
  await s.start();
  process.env['FAKE_LOG'] = log();
  const video = join(s.tmp, 'hop.mp4');
  const make = ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=8'];
  spawnSync(findFfmpeg()!, [...make, '-pix_fmt', 'yuv420p', video]);
  s.config.save({ ideas: true });
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['hop'] })).body.id;
  await s.ready(id);
  await idle();
}, 60_000);
afterAll(async () => {
  delete process.env['FAKE_LOG'];
  await s.clear();
});

it('offers three films by itself once the footage is ready, and changes nothing', async () => {
  expect(await titles('story')).toEqual([
    'One chance to land',
    'The quiet island',
    'From gate to gate',
  ]);
  const v = await s.view(id);
  expect([v.cut, v.stage]).toEqual([null, 'ready']);
  // This footage has no flight data, so its pictures are looked at; nothing more is allowed.
  const { args } = asked().at(-1)!;
  expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read(./studio/sheets/**)');
  const chats = (await s.call<ChatSummary[]>('GET', `/api/flights/${id}/chats`)).body;
  expect(chats).toMatchObject([{ kind: 'ideas', title: 'Ideas for the film' }]);
});

it('looks for others that start from the pilot’s words', async () => {
  await ideas('story', 'Something about the wind');
  expect(await titles('story')).toContain('The quiet island, another way');
  const { text } = asked().at(-1)!;
  expect(text).toContain('"Something about the wind"');
  expect(text).toContain('"The quiet island"');
});

it('goes on to the next choice after each step', async () => {
  expect((await ideas('change')).status).toBe(200); // refused by the work itself: there is no cut yet
  expect(await titles('change')).toEqual([]);
  await s.run(id, 'cut', 'The quiet island: calm');
  await idle();
  expect(await titles('change')).toContain('Open on the landing');
  // The films not chosen stay on offer, to start over with.
  expect(await titles('story')).toHaveLength(3);
  expect(asked().some((a) => a.text.includes('The pilot asks: The quiet island: calm'))).toBe(true);

  await s.run(id, 'note', 'Shorter taxi');
  const p = (await s.view(id)).proposal;
  expect(p?.ways.map((w) => w.title)).toEqual(['A light touch', 'Straight to the runway']);

  await s.run(id, 'render');
  await idle();
  expect(await titles('publish')).toContain('Will it land?');
}, 60_000);

it('renders first when the cut is newer than the film, then makes the kit from the angle', async () => {
  const v = await s.view(id);
  await s.call('PUT', `/api/flights/${id}/cut`, {
    cut: { ...v.cut!, clips: v.cut!.clips.slice(0, 2) },
    revision: v.revision,
  });
  expect((await s.view(id)).films[0]?.current).toBe(false);
  expect((await s.run(id, 'publish', 'Will it land?: a question')).error).toBe('');
  expect((await s.view(id)).films[0]?.current).toBe(true);
  expect((await s.call<Kit>('GET', `/api/flights/${id}/kit`)).body.pieces).toHaveLength(1);
  expect(asked().at(-1)?.text).toContain(
    'The pilot chose how to present it: "Will it land?: a question"',
  );
}, 60_000);

it('stays silent when it is turned off, or past the amount for the month', async () => {
  const count = () => asked().length;
  for (const change of [{ ideas: false }, { ideas: true, monthly: 1 }]) {
    s.config.save(change);
    const before = count();
    await s.run(id, 'cut');
    await idle();
    expect(count() - before).toBe(2); // the cut and its correction
  }
  s.config.save({ monthly: null });
}, 60_000);

it('reads what it can of a file that is damaged', async () => {
  writeFileSync(
    join((await s.view(id)).folder, 'studio', 'ideas.json'),
    '{"story":[{"title":"x"}],"change":[{"title":"A","pitch":"B"}]}',
  );
  expect((await s.view(id)).ideas).toEqual({
    story: [],
    change: [{ title: 'A', pitch: 'B' }],
  });
  expect((await ideas('nothing')).status).toBe(422);
});

it('lets the pilot choose a shot plan, change it, or fly with none', async () => {
  await s.call('POST', '/api/plan', { text: 'Calm' });
  await until(() => !s.jobs.running);
  const state = async () => (await s.call<AppState>('GET', '/api/state')).body;
  let now = await state();
  expect(now.plan).toBeNull(); // offered, not chosen
  expect(now.plans.map((p) => p.title)).toEqual([
    'The coast comes closer',
    'Alone over the sea',
    'A working day',
  ]);
  await s.call('POST', '/api/plan/choose', { n: 1 });
  now = await state();
  expect(now.plan?.say).toBe('Long, wide and silent.');
  expect(now.plans).toHaveLength(3);
  expect((await s.call('POST', '/api/plan/choose', { n: 7 })).status).toBe(404);
  // None was chosen: they still belong to this flight, and are not offered for the next.
  s.studio.choosePlan(null);
  s.flights.adoptPlan(id);
  now = await state();
  expect([now.plan, now.plans]).toEqual([null, []]);
});
