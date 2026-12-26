import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Job, Narration, NarrationView } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
const log = join(s.tmp, 'fake.jsonl');
let id = '';
let dir = '';
const ran = (cmd: string) =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { cmd?: string })
        .filter((r) => r.cmd === cmd).length
    : 0;
const url = (what: string) => `/api/flights/${id}/${what}`;
const view = async () => (await s.call<NarrationView>('GET', url('narration'))).body;
const change = async (to: Partial<Narration>) =>
  s.call('PUT', url('narration'), { ...(await view()).script, ...to });
const speak = async () => {
  const { id: job } = (await s.call<Job>('POST', url('voice'), {})).body;
  return until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
};
const film = async () => (await s.view(id)).films[0]!;

beforeAll(async () => {
  await s.start();
  process.env['FAKE_LOG'] = log;
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=20'],
    ...['-f', 'lavfi', '-i', 'sine=duration=20', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
  // What whisper would have heard.
  writeFileSync(
    join(dir, 'studio', 'takes', 'Evening.speech.json'),
    JSON.stringify([{ from: 13, to: 14, text: 'Welcome a board' }]),
  );
  expect((await s.run(id, 'cut')).error).toBe('');
  expect((await s.run(id, 'render')).error).toBe('');
}, 60_000);
afterAll(() => {
  delete process.env['FAKE_LOG'];
  return s.clear();
});

it('writes a script that changes nothing until it has a voice', async () => {
  expect((await s.run(id, 'narrate', 'Calm')).error).toBe('');
  const v = await view();
  expect(v.script).toMatchObject({ on: false, captions: false });
  expect(v.lines).toMatchObject([
    { id: 'n1', at: 0, file: null },
    { id: 'n2', file: null },
  ]);
  expect(await film()).toMatchObject({ current: true, subtitles: false });
  // On without a voice: refused before anything is rendered, and nothing is sent anywhere.
  await change({ on: true });
  expect((await s.run(id, 'render')).error).toContain('no voice yet');
  expect(ran('tts')).toBe(0);
}, 40_000);

it('speaks only what is new, then lays it on the picture that is there', async () => {
  expect((await speak()).error).toBe('');
  expect((await view()).lines.every((l) => l.file !== null && l.seconds === 0.8)).toBe(true);
  expect((await speak()).error).toBe('');
  expect(ran('tts')).toBe(1);
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, subtitles: true });
  expect(readFileSync(join(dir, 'final.srt'), 'utf8')).toMatch(
    /00:00:00,000 --> .*\nLisbon, early\./,
  );
  const heard = await s.call('GET', `/media/${id}/${(await view()).lines[0]!.file ?? ''}`);
  expect([heard.status, heard.type]).toEqual([200, 'audio/mpeg']);
  for (const f of ['mix.mp4', 'mix-voice.mp4', 'subtitles.srt'])
    expect(existsSync(join(dir, 'studio', f)), f).toBe(false);
}, 40_000);

it('writes the words on the picture, as the user has them', async () => {
  const { quotes } = await view();
  expect(quotes).toMatchObject([{ heard: 'Welcome a board' }]);
  const { seg, t0 } = quotes[0]!;
  await change({ captions: true, quotes: [{ seg, t0, text: 'Welcome aboard, 100% clear' }] });
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(readFileSync(join(dir, 'final.srt'), 'utf8')).toContain('Welcome aboard, 100% clear');
  expect(existsSync(join(dir, 'studio', '.captions'))).toBe(false);
}, 40_000);

it('keeps the user’s script until they take another', async () => {
  const { script } = await view();
  const lines = [{ ...script.lines[0]!, text: 'My own words' }];
  await change({ lines });
  expect((await s.run(id, 'narrate')).error).toBe('');
  expect(await view()).toMatchObject({ script: { lines }, offer: [{ id: 'n1' }, { id: 'n2' }] });
  await s.call('POST', url('narration/decide'), { accept: false });
  expect(await view()).toMatchObject({ script: { lines }, offer: null });
  expect((await s.call('POST', url('narration/decide'), { accept: true })).status).toBe(409);
  expect((await s.run(id, 'narrate')).error).toBe('');
  await s.call('POST', url('narration/decide'), { accept: true });
  expect((await view()).script.lines).toHaveLength(2);
}, 40_000);

it('refuses what can’t be laid on the film, and leaves out what has no place', async () => {
  const { script } = await view();
  const [a, b] = script.lines;
  expect((await change({ lines: [a!, { ...b!, id: a!.id }] })).status).toBe(422);
  await change({ lines: [{ ...a!, clip: 'outro', after: 500 }] });
  expect((await s.run(id, 'render')).error).toContain('after the film ends');
  await change({ lines: [{ ...a!, clip: 'gone' }], quotes: [], captions: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, subtitles: false });
  // Changed while it renders: the film has the words it started with, and is behind.
  const { quotes } = await view();
  const { seg, t0 } = quotes[0]!;
  await change({ quotes: [{ seg, t0, text: 'First words' }] });
  const { id: job } = (await s.call<Job>('POST', url('do/render'))).body;
  await change({ quotes: [{ seg, t0, text: 'Other words' }] });
  await until(() => s.jobs.list.find((j) => j.id === job && j.state === 'done'));
  expect(readFileSync(join(dir, 'final.srt'), 'utf8')).toContain('First words');
  expect(await film()).toMatchObject({ current: false });
  await change({ quotes: [] });
  await change({ on: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, subtitles: false });
  expect(existsSync(join(dir, 'studio', 'picture.mp4'))).toBe(false);
}, 60_000);
