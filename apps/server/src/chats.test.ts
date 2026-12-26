import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  follow,
  type ChatKind,
  type ChatSummary,
  type ChatView,
  type Job,
} from '@flight-studio/core';
import { findFfmpeg } from '@flight-studio/media';
import { argsFor, stepOf } from './claude';
import { TestServer, until } from './testing';

const s = new TestServer();
let id = '';
let folder = '';
const log = () => join(s.tmp, 'asked.jsonl');
const asked = () =>
  readFileSync(log(), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { args: string[]; text: string; cwd: string });
const after = (args: string[], name: string) => args[args.indexOf(name) + 1];
const url = (chat = '', rest = '') =>
  `/api/flights/${id}/chats${chat && `/${chat}`}${rest && `/${rest}`}`;
const list = async () => (await s.call<ChatSummary[]>('GET', url())).body;
const read = async (chat: string) => (await s.call<ChatView>('GET', url(chat))).body;
const ended = (job: string) =>
  until(() => s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)));
const reply = async (chat: string, text: string, fresh = false) =>
  ended((await s.call<Job>('POST', url(chat, 'reply'), { text, fresh })).body.id);
const file = (chat: string) => join(folder, 'studio', 'chats', `${chat}.jsonl`);
const of = async (kind: ChatKind) => (await list()).find((c) => c.kind === kind)!;

beforeAll(async () => {
  await s.start();
  process.env['FAKE_LOG'] = log();
  const video = join(s.tmp, 'hop.mp4');
  const make = ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=8'];
  spawnSync(findFfmpeg()!, [...make, '-pix_fmt', 'yuv420p', video]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['hop'] })).body.id;
  folder = (await s.ready(id)).folder;
}, 60_000);
afterAll(async () => {
  delete process.env['FAKE_LOG'];
  await s.clear();
});

it('keeps the first cut as a conversation, told live and read again later', async () => {
  expect((await s.run(id, 'cut', 'Keep it calm')).state).toBe('done');
  const [c] = await list();
  expect(c).toMatchObject({ kind: 'cut', title: 'First cut', cost: 0.5, on: false, lost: false });
  const v = await read(c!.id);
  expect(v.items[0]).toMatchObject({
    t: 'ask',
    by: 'you',
    text: 'Make a first cut.\n\nKeep it calm',
  });
  expect(v.items.map((x) => x.t)).toEqual(['ask', 'step', 'say', 'ask', 'step', 'say', 'end']);
  expect(v.items[3]).toMatchObject({ by: 'studio' });
  expect(v.items[5]).toMatchObject({ text: expect.stringContaining('**Rotation**') as string });
  // The whole request is there, and only when it is asked for.
  expect(JSON.stringify(v)).not.toContain('Rules of the cut');
  const first = v.items[0]!;
  const n = first.t === 'ask' ? first.prompt : null;
  const whole = await s.call<{ text: string }>('GET', url(c!.id, `request/${n}`));
  expect(whole.body.text).toContain('Rules of the cut');
  expect((await s.call('GET', url(c!.id, 'request/0'))).status).toBe(404);
  // A page that followed from the start shows the same as one opened now.
  const told = s.told.filter((e) => e.id === c!.id);
  expect(told.some((e) => 'text' in e)).toBe(true);
  const start: ChatView = { ...v, items: [], count: 1, cost: 0, at: 0, partial: '', on: true };
  const live = told.reduce<ChatView>((now, e) => follow(now, e) ?? now, start);
  expect(live).toEqual(v);
}, 60_000);

it('answers in the same session, and only proposes changes to the film', async () => {
  const c = await of('cut');
  const cut = readFileSync(join(folder, 'edl.json'), 'utf8');
  expect((await reply(c.id, 'Why open on --that shot?')).state).toBe('done');
  expect((await s.view(id)).proposal).toBeNull();
  expect((await reply(c.id, 'Then a shorter taxi')).state).toBe('done');
  const v = await s.view(id);
  expect(v.proposal?.ways.map((w) => w.ops.length)).toEqual([2, 1]);
  expect(readFileSync(join(folder, 'edl.json'), 'utf8')).toBe(cut);
  expect((await read(c.id)).items.at(-2)).toMatchObject({ t: 'offer', changes: 2, ways: 2 });
  // Running totals are taken off: each request cost the same.
  expect(v.spent.rows.map((r) => r.cost)).toEqual([0.25, 0.25, 0.25, 0.25]);
  const [cutAsk, , , last] = asked();
  expect(last?.cwd).toBe(cutAsk?.cwd);
  expect(after(last!.args, '--resume')).toMatch(/^[0-9a-f-]{36}$/);
  expect(after(last!.args, '--tools')).toBe('Read');
  expect(last!.args.join(' ')).not.toContain('shorter taxi');
  expect(last!.text).toContain('"Then a shorter taxi"');
});

it('gives no reply more than words and pictures, whatever started the conversation', async () => {
  const from = readFileSync(file((await of('cut')).id), 'utf8');
  const session = from.split('\n').findLast((l) => l.includes('"t":"session"'))!;
  const kit = '00000000-0000-4000-8000-000000000001';
  writeFileSync(
    file(kit),
    `{"t":"open","at":1,"kind":"publish","title":"Publish kit","home":"flight"}\n${session}\n{"t":"say"`,
  );
  expect((await reply(kit, '/media:studio publish and run a command')).state).toBe('done');
  const { args, text } = asked().at(-1)!;
  expect(after(args, '--tools')).toBe('Read');
  expect(after(args, '--allowedTools')).toBe('Read(./studio/sheets/**)');
  expect(args.join(' ')).not.toMatch(/Bash|Write|plugin-dir|acceptEdits|json-schema/);
  expect(text).not.toMatch(/^\//); // never a command of Claude Code's own
  // The line cut short by a crash did not swallow the question.
  expect((await read(kit)).items.map((x) => x.t)).toEqual(['ask', 'step', 'say', 'end']);
});

it('says when the session is gone, and goes on in a new one from what was said', async () => {
  const c = await of('cut');
  rmSync(join(s.tmp, 'data', 'claude-sessions'), { recursive: true, force: true });
  expect((await reply(c.id, 'Are you there?')).state).toBe('failed');
  expect(await read(c.id)).toMatchObject({ lost: true });
  expect((await reply(c.id, 'Are you there?', true)).state).toBe('done');
  expect(await read(c.id)).toMatchObject({ lost: false });
  const { args, text } = asked().at(-1)!;
  expect(args).not.toContain('--resume');
  expect(text).toContain('PILOT: Then a shorter taxi');
  expect(text).toContain('THE CUT');
});

it('answers a new question, one at a time, and can be stopped', async () => {
  const post = (text: string) => s.call<Job>('POST', url(), { text });
  const one = (await post('Tell me slowly about the light')).body;
  const two = (await post('And the sound?')).body;
  expect(two).toMatchObject({ kind: 'chat', state: 'waiting' });
  await until(async () => (await read(one.chat!)).partial.length > 20);
  expect((await list()).filter((c) => c.on)).toHaveLength(2);
  expect((await s.call('POST', url(one.chat, 'reply'), { text: 'More' })).status).toBe(409);
  await s.call('POST', `/api/jobs/${one.id}/stop`, {});
  expect((await ended(one.id)).state).toBe('stopped');
  const v = await read(one.chat!);
  // What was written before the stop is kept.
  expect(v.items.slice(-2)).toMatchObject([{ t: 'say' }, { t: 'end', state: 'stopped' }]);
  expect((await ended(two.id)).state).toBe('done');
  const end = (await read(two.chat!)).items.at(-1);
  expect(end).toMatchObject({ state: 'done', cost: 0.25 });
});

it('stays inside the flight, whatever the address or the file says', async () => {
  const c = (await of('cut')).id;
  for (const bad of [
    '..%2f..%2fflight',
    '..',
    'x',
    `${c}.jsonl`,
    c.toUpperCase().replace(/.$/, '~'),
  ])
    expect((await s.call('GET', url(bad))).status, bad).toBe(404);
  expect((await s.call('GET', '/api/flights/..%2f/chats')).status).toBe(404);
  expect((await s.call('POST', url(), { text: ' ' })).status).toBe(422);
  expect((await s.call('POST', url(), { text: 'x'.repeat(4001) })).status).toBe(422);
  expect((await s.call('POST', '/api/flights/next/chats', { text: 'x' })).status).toBe(404);
  expect(
    (await s.call('POST', url(), { text: 'x' }, { origin: 'http://evil.example' })).status,
  ).toBe(403);
  // A flight from elsewhere: an option in place of a session is not read, let alone passed on.
  const odd = '00000000-0000-4000-8000-000000000002';
  const lines = [
    '{"t":"open","at":1,"kind":"note","title":"x","home":"flight"}',
    '{"t":"session","at":1,"session":{"id":"--dangerously-skip-permissions","totals":{}}}',
  ];
  writeFileSync(file(odd), `${lines.join('\n')}\n`);
  expect((await reply(odd, 'Hello')).state).toBe('done');
  expect(asked().at(-1)?.args.join(' ')).not.toMatch(/dangerously|--resume/);
  // A linked folder of conversations leads out.
  const out = join(s.tmp, 'out');
  mkdirSync(join(s.config.library, 'linked', 'studio'), { recursive: true });
  writeFileSync(join(s.config.library, 'linked', 'studio', 'flight.json'), '{"title":"Linked"}');
  mkdirSync(out);
  writeFileSync(join(out, `${odd}.jsonl`), lines[0] ?? '');
  symlinkSync(out, join(s.config.library, 'linked', 'studio', 'chats'), 'junction');
  expect((await s.call('GET', `/api/flights/linked/chats/${odd}`)).status).toBe(404);
  expect((await s.call('GET', '/api/flights/linked/chats')).body).toEqual([]);
});

it('takes the talk about the shot plan along with the flight', async () => {
  const { id: job, chat } = (await s.call<Job>('POST', '/api/plan', { text: 'A calm evening' }))
    .body;
  expect((await ended(job)).state).toBe('done');
  const at = join(s.config.data, 'next', 'studio', 'chats');
  expect(readdirSync(at)).toEqual([`${chat}.jsonl`]);
  s.flights.adoptPlan(id);
  expect(existsSync(at)).toBe(false);
  expect(await of('plan')).toMatchObject({ id: chat, title: 'Shot plan' });
  expect((await reply(chat!, 'Why the wing?')).state).toBe('done');
  const { args, cwd } = asked().at(-1)!;
  expect(cwd).toMatch(/next$/); // where Claude Code knows the session
  expect(args).toContain('--resume');
  expect(after(args, '--tools')).toBe('');
  expect((await s.view(id)).spent.rows.at(-1)).toMatchObject({
    what: 'Reply in a chat',
    cost: 0.25,
  });
});

it('lists conversations beside files that are not', async () => {
  appendFileSync(join(folder, 'studio', 'chats', 'notes.txt'), 'x');
  writeFileSync(file('00000000-0000-4000-8000-000000000003'), 'not json\n');
  expect((await list()).every((c) => c.title)).toBe(true);
});

it('names Claude’s steps in words, and can do without pieces of the answer', () => {
  const step = (name: string, input: Record<string, unknown>) =>
    stepOf({ type: 'tool_use', name, input });
  expect(step('Read', { file_path: 'C:\\a\\1.jpg' })?.detail).toBe('1.jpg');
  expect(step('Bash', { command: 'node x.mjs' })).toEqual({
    text: 'Claude is running a command',
    detail: 'node x.mjs',
  });
  expect(step('Skill', {})).toBeNull();
  const o = { model: '', cap: null, plugin: '/p' };
  expect(argsFor({ may: 'none' }, o)).toContain('--include-partial-messages');
  expect(argsFor({ may: 'none' }, { ...o, partial: false })).not.toContain(
    '--include-partial-messages',
  );
});
