import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type {
  ChatSummary,
  FlightSummary,
  HighlightView,
  Job,
  ShortsView,
} from '@flight-studio/core';
import { TestServer, until } from './testing';

/** Changes to the highlight and the Shorts, proposed in a conversation like those to the film. */
const s = new TestServer();
let id = '';
let dir = '';
const url = (what: string) => `/api/flights/${id}/${what}`;
const shorts = async () => (await s.call<ShortsView>('GET', url('shorts'))).body;
const highlight = async () =>
  (await s.call<HighlightView>('GET', url('highlight'))).body.highlight!.cut;
const proposal = async () => (await s.view(id)).proposal;
const decide = (taken: object) =>
  s.call('POST', url('proposal/decide'), { accepted: [], ...taken });
const done = (job: Job) =>
  until(() =>
    s.jobs.list.find((j) => j.id === job.id && !['waiting', 'running'].includes(j.state)),
  );
const sent = () => {
  const lines = readFileSync(join(s.tmp, 'asked.jsonl'), 'utf8').trim().split('\n');
  return lines.map((l) => JSON.parse(l) as { text: string; args: string[] });
};

beforeAll(async () => {
  await s.start();
  process.env['FAKE_LOG'] = join(s.tmp, 'asked.jsonl');
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=20'],
    ...['-f', 'lavfi', '-i', 'sine=duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
  expect((await s.run(id, 'cut')).error).toBe('');
}, 60_000);
afterAll(async () => {
  delete process.env['FAKE_LOG'];
  await s.clear();
});

it('asks for nothing about films that are not there', async () => {
  expect((await s.run(id, 'note', 'A change to the highlight')).error).toBe('');
  expect(await proposal()).toBeNull();
  const { text, args } = sent().at(-1)!;
  expect(text).toContain('no highlight and no Shorts yet');
  expect(args.join(' ')).not.toContain('"highlight"');
}, 60_000);

it('proposes changes to both, and makes only those that are accepted', async () => {
  expect((await s.run(id, 'highlight')).error).toBe('');
  expect((await s.run(id, 'shorts')).error).toBe('');
  const film = readFileSync(join(dir, 'edl.json'), 'utf8');
  const [best, small] = [await highlight(), (await shorts()).shorts.list];
  expect((await s.run(id, 'note', 'Change the highlight and the first Short')).error).toBe('');
  const p = await proposal();
  // What would change nothing is not proposed.
  expect(p?.ops).toEqual([]);
  expect(p?.highlight.map((o) => o.op)).toEqual(['change', 'remove']);
  expect(p?.shorts.map((c) => c.op.op)).toEqual(['change', 'add']);
  // The new shot comes with the place of the aircraft, read from a picture of it.
  expect(p?.shorts[0]).not.toHaveProperty('box');
  expect(p?.shorts[1]?.box).toMatchObject({ left: 700, right: 1100 });
  const all = (await s.call<FlightSummary[]>('GET', '/api/flights')).body;
  expect(all[0]).toMatchObject({ changes: 4, changesOn: '/shorts' });
  expect([await highlight(), (await shorts()).shorts.list]).toEqual([best, small]);

  await decide({});
  expect(await proposal()).toBeNull();
  expect((await s.call('POST', url('proposal/back'))).status).toBe(200);
  expect(await proposal()).toEqual(p);

  await decide({ highlight: [0], shorts: [1] });
  const after = await highlight();
  expect(after.clips.map((c) => c.id)).toEqual(best.clips.map((c) => c.id));
  expect(after.clips[0]).toMatchObject({ title: 'Only one runway' });
  const [one, ...rest] = (await shorts()).shorts.list;
  expect(one!.clips.map((c) => c.id)).toEqual(['s1', 's2', 's4', 's3']);
  expect(one!.clips[0]).toEqual(small[0]!.clips[0]);
  expect(one!.clips[2]).toMatchObject({ in: 1, out: 3, box: { left: 700 } });
  expect(rest).toEqual(small.slice(1));
  expect(readFileSync(join(dir, 'edl.json'), 'utf8')).toBe(film);
  expect(await proposal()).toBeNull();
  const said = s.flights.choices(id).slice(-4);
  expect(said.map((c) => c.did)).toEqual(['accepted', 'rejected', 'rejected', 'accepted']);
  expect(said[0]!.what).toContain('In the highlight: ');
  expect(said[3]!.what).toContain('In the Short “');
}, 60_000);

it('goes on from the conversation that made them, and knows the page it is written on', async () => {
  const chats = (await s.call<ChatSummary[]>('GET', url('chats'))).body;
  const chat = chats.find((c) => c.kind === 'shorts')!;
  const { body } = await s.call<Job>('POST', url(`chats/${chat.id}/reply`), {
    ...{ text: 'Another title for the first Short', looking: 'shorts' },
  });
  expect((await done(body)).error).toBe('');
  expect((await proposal())?.shorts).toHaveLength(2);
  const asked = sent().findLast((x) => x.text.startsWith('The pilot answers'))!;
  expect(asked.text).toContain('from the page of the Shorts');
  expect(asked.text).toContain('THE HIGHLIGHT');
}, 60_000);

it('drops what is about a film that is gone, and keeps the rest', async () => {
  expect((await s.run(id, 'note', 'Change the highlight and the first Short')).error).toBe('');
  expect((await s.run(id, 'highlight')).error).toBe('');
  expect(await proposal()).toMatchObject({ highlight: [], shorts: [{}, {}] });
  await decide({});
  await s.call('DELETE', url('shorts/1'));
  // Rejected, and then its Short was deleted.
  expect((await s.call('POST', url('proposal/back'))).status).toBe(409);
}, 60_000);

it('reads Shorts from before their shots had names, without calling their videos old', async () => {
  const [one] = (await shorts()).shorts.list;
  const make = (await s.call<Job>('POST', url('shorts/make'), { which: [one!.id] })).body;
  expect((await done(make)).error).toBe('');
  const file = join(dir, 'studio', 'shorts.json');
  const { list } = JSON.parse(readFileSync(file, 'utf8')) as {
    list: { clips: Record<string, unknown>[] }[];
  };
  const old = list.map((x) => ({ ...x, clips: x.clips.map(({ id: _id, ...c }) => c) }));
  writeFileSync(file, JSON.stringify({ list: old }));
  const v = await shorts();
  expect(v.shorts.list[0]!.clips.map((c) => c.id)).toEqual(['s1', 's2', 's3']);
  expect(v.views[0]!.current).toBe(true);
}, 60_000);
