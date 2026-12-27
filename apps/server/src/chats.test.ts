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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  follow,
  THE_PC,
  type AppState,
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
  s.config.save({
    effort: 'medium',
    work: { cut: { model: 'opus', effort: 'high' }, question: { model: 'haiku' } },
  });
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
  expect(v.proposal?.ops).toHaveLength(2);
  expect(readFileSync(join(folder, 'edl.json'), 'utf8')).toBe(cut);
  expect((await read(c.id)).items.at(-2)).toMatchObject({ t: 'offer', changes: 2 });
  // Running totals are taken off: each request cost the same.
  expect(v.spent.rows.map((r) => r.cost)).toEqual([0.25, 0.25, 0.25, 0.25]);
  const [cutAsk, , , last] = asked();
  expect(last?.cwd).toBe(cutAsk?.cwd);
  expect(after(last!.args, '--resume')).toMatch(/^[0-9a-f-]{36}$/);
  expect(after(last!.args, '--tools')).toBe('Read,Grep,WebSearch,WebFetch');
  expect(last!.args.join(' ')).not.toContain('shorter taxi');
  expect(last!.text).toContain('"Then a shorter taxi"');
});

it('asks each kind of work with its own model and effort', async () => {
  const [cut, again, , reply] = asked().map((r) => r.args);
  for (const args of [cut!, again!]) {
    expect(after(args, '--model')).toBe('opus');
    expect(after(args, '--effort')).toBe('high');
  }
  // A reply is one, also in the conversation of the cut.
  expect(after(reply!, '--model')).toBe('haiku');
  expect(after(reply!, '--effort')).toBe('medium');
  process.env['FAKE_OLD'] = '1';
  try {
    const old = await s.run(id, 'critic');
    expect(old.error).toContain('too old to set the effort');
  } finally {
    delete process.env['FAKE_OLD'];
  }
});

describe('asks before it reads the flight', () => {
  type Permit = Extract<ChatView['items'][number], { t: 'permit' }>;
  const questions = (v: ChatView) => v.items.filter((x): x is Permit => x.t === 'permit');
  const begin = async (text: string) =>
    (await s.call<Job>('POST', url(), { text })).body as Job & { chat: string };
  const waits = (chat: string) =>
    until(async () => questions(await read(chat)).find((x) => x.how === null));
  const say = (chat: string, question: string, how: string) =>
    s.call('POST', url(chat, 'permit'), { question, how });
  const last = async (chat: string) =>
    (await read(chat)).items.findLast((x) => x.t === 'say')?.text ?? '';
  const asks = async () => (await s.call<AppState>('GET', '/api/state')).body.asks;

  it('waits for each file, and goes on with what the pilot says', async () => {
    const job = await begin('What do the logs say?');
    const first = await waits(job.chat);
    expect(first).toMatchObject({ ability: 'flight', detail: 'edl.json' });
    expect(await asks()).toEqual({ flight: id, chat: job.chat });
    expect((await say(job.chat, first.id, 'late')).status).toBe(422);
    expect((await say((await of('cut')).id, first.id, 'once')).status).toBe(409);
    expect((await say(job.chat, first.id, 'once')).status).toBe(200);
    expect((await say(job.chat, first.id, 'refused')).status).toBe(409);
    const second = await waits(job.chat);
    expect(second.detail).toBe('touchdown');
    await say(job.chat, second.id, 'refused');
    expect((await ended(job.id)).state).toBe('done');
    const text = await last(job.chat);
    expect(text).toContain('Read worked.');
    expect(text).toContain('Grep was not allowed: The pilot refused');
    // Outside the flight nobody is even asked.
    expect(text).toContain('Read was not allowed: That file is not in this flight');
    expect(questions(await read(job.chat)).map((x) => x.how)).toEqual(['once', 'refused']);
    expect(await asks()).toBeNull();
  });

  it('is asked once when all of it is allowed', async () => {
    const job = await begin('What do the logs say?');
    await say(job.chat, (await waits(job.chat)).id, 'answer');
    expect((await ended(job.id)).state).toBe('done');
    expect(await last(job.chat)).toContain('Grep worked.');
    expect(questions(await read(job.chat))).toHaveLength(1);
  });

  it('goes on without an answer after a while, and ends at once when it is stopped', async () => {
    const { chats } = s.parts;
    const { patience } = chats;
    chats.patience = 200;
    try {
      const job = await begin('What do the logs say?');
      expect((await ended(job.id)).state).toBe('done');
      expect(questions(await read(job.chat)).map((x) => x.how)).toEqual(['late', 'late']);
    } finally {
      chats.patience = patience;
    }
    const job = await begin('What do the logs say?');
    await waits(job.chat);
    await s.call('POST', `/api/jobs/${job.id}/stop`);
    expect((await ended(job.id)).state).toBe('stopped');
    expect(await asks()).toBeNull();
    // It was not the pilot who refused.
    expect(questions(await read(job.chat)).map((x) => x.how)).toEqual([null]);
  });

  it('offers nothing that is off, and says so', async () => {
    const { may } = s.config.settings;
    s.config.save({ may: { web: 'off', flight: 'off', install: 'on' } });
    try {
      const job = await begin('What do the logs say?');
      expect((await ended(job.id)).state).toBe('done');
      const { args, text } = asked().at(-1)!;
      expect(after(args, '--tools')).toBe('Read');
      expect(text).toContain('the pilot turned that off under Settings');
      expect(text).toContain('You can’t read the files of the flight');
      expect(text).not.toContain('"edl.json"');
      expect(await last(job.chat)).toContain('Read was not allowed: The pilot turned this off');
    } finally {
      s.config.save({ may });
    }
  });
});

it('gives no reply a command, whatever started the conversation', async () => {
  const from = readFileSync(file((await of('cut')).id), 'utf8');
  const session = from.split('\n').findLast((l) => l.includes('"t":"session"'))!;
  const kit = '00000000-0000-4000-8000-000000000001';
  writeFileSync(
    file(kit),
    `{"t":"open","at":1,"kind":"publish","title":"Publish kit","home":"flight"}\n${session}\n{"t":"say"`,
  );
  expect((await reply(kit, '/media:studio publish and run a command')).state).toBe('done');
  const { args, text } = asked().at(-1)!;
  expect(after(args, '--tools')).toBe('Read,Grep,WebSearch,WebFetch');
  // Every use of them is asked for first, and nothing is allowed ahead.
  expect(JSON.parse(after(args, '--settings')!)).toEqual({
    permissions: { ask: ['Read', 'Grep', 'WebSearch', 'WebFetch'] },
  });
  expect(after(args, '--permission-prompt-tool')).toBe('mcp__studio__allow');
  expect(args).not.toContain('--allowedTools');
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
  expect(after(args, '--tools')).toBe('WebSearch,WebFetch'); // no pictures before a flight
  expect((await s.view(id)).spent.rows.at(-1)).toMatchObject({
    what: 'Reply in a chat',
    cost: 0.25,
  });
});

it('looks things up on the web, and says where', async () => {
  const { body } = await s.call<Job>('POST', url(), {
    text: 'Look on the web for the wind limits',
  });
  expect((await ended(body.id)).state).toBe('done');
  const { items } = await read(body.chat!);
  expect(items.filter((x) => x.t === 'step')).toMatchObject([
    { text: 'Claude is searching the web', detail: 'Madeira airport wind limits' },
    { text: 'Claude is reading a page', detail: 'https://example.com/madeira' },
  ]);
  const { text } = asked().at(-1)!;
  expect(text).toContain('You can search the web');
  expect(text).toContain('You can’t install anything else');
  expect(text).not.toContain('The app can install it');
});

describe('with something missing', () => {
  const given = process.env['FS_PYTHON'];
  beforeAll(() => {
    delete process.env['FS_PYTHON'];
  });
  afterAll(() => {
    process.env['FS_PYTHON'] =
      given ?? join(import.meta.dirname, '../../../tests/fakes/python.mjs');
  });
  const say = async (address: string, text: string) => {
    const { body } = await s.call<Job>('POST', address, { text });
    expect((await ended(body.id)).state).toBe('done');
    return (await read(body.chat!)).items;
  };
  const settled = () =>
    until(() => s.jobs.list.every((j) => !['waiting', 'running'].includes(j.state)));

  it('installs nothing that was not asked for', async () => {
    const items = await say(url(), 'What do you see?');
    expect(items.some((x) => x.t === 'say')).toBe(true);
    expect(items.some((x) => x.t === 'setup')).toBe(false);
    expect(asked().at(-1)?.text).toContain('- music: Music and voice.');
    expect(s.installed).toEqual([]);
  });

  it('installs what the pilot asks for, in a question and in a note, and only what is missing', async () => {
    for (const address of [url(), `/api/flights/${id}/do/note`]) {
      s.installed.length = 0;
      const items = await say(address, 'Install the music tools');
      expect(items.slice(-3)).toMatchObject([
        { t: 'say' },
        { t: 'setup', part: 'music' },
        { t: 'end', state: 'done' },
      ]);
      await settled();
      expect(s.installed).toEqual(['music']);
      const { args } = asked().at(-1)!;
      expect(args.join(' ')).not.toMatch(/Bash|Write|acceptEdits|winget/);
      // The stand-in put nothing in its place, and that is not called done.
      const job = s.jobs.list.findLast((j) => j.kind === 'setup-music');
      expect(job).toMatchObject({ flight: THE_PC, state: 'failed' });
      expect(job?.error).toMatch(/can’t find it yet/);
    }
  });

  it('leaves installing to the pilot when it has to ask, and names nothing when that is off', async () => {
    const { may } = s.config.settings;
    s.installed.length = 0;
    try {
      s.config.save({ may: { ...may, install: 'ask' } });
      const items = await say(url(), 'Install the music tools');
      // The page has the key to set it up under this.
      expect(items.at(-2)).toMatchObject({ t: 'setup', part: 'music' });
      expect(asked().at(-1)?.text).toContain('the key to install it is under your answer');
      s.config.save({ may: { ...may, install: 'off' } });
      const none = await say(url(), 'Install the music tools');
      expect(none.some((x) => x.t === 'setup')).toBe(false);
      expect(asked().at(-1)?.text).toContain('Music and voice. Only the pilot can do this');
      await settled();
      expect(s.installed).toEqual([]);
    } finally {
      s.config.save({ may });
    }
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
  const o = { model: '', effort: '', cap: null, plugin: '/p' } as const;
  expect(argsFor({ may: 'none' }, o)).toContain('--include-partial-messages');
  // A conversation whose gate did not open may ask, and there is nobody to say yes.
  const gate = { tools: ['Read'], decide: () => Promise.resolve({ allow: true as const }) };
  const shut = argsFor({ may: 'talk', gate }, o);
  expect(after(shut, '--settings')).toBe('{"permissions":{"ask":["Read"]}}');
  expect(shut.join(' ')).not.toMatch(/permission-prompt-tool|allowedTools/);
  expect(after(argsFor({ may: 'talk' }, o), '--tools')).toBe('');
  expect(argsFor({ may: 'none' }, { ...o, partial: false })).not.toContain(
    '--include-partial-messages',
  );
});
