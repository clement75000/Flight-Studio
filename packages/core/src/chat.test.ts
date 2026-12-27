import { expect, it } from 'vitest';
import {
  chatLineSchema,
  fieldSoFar,
  follow,
  readChat,
  sessionSchema,
  transcript,
  type ChatLine,
  type ChatView,
} from './chat';

const open: ChatLine = { t: 'open', at: 1, kind: 'note', title: 'Shorter taxi', home: 'flight' };
const ask: ChatLine = { t: 'ask', at: 2, by: 'you', text: 'Shorter taxi' };
const end = (state: 'done' | 'lost', cost = 0.5): ChatLine => ({
  t: 'end',
  at: 9,
  state,
  error: '',
  cost,
  tokens: 10,
});
const session: ChatLine = { t: 'session', at: 3, session: { id: 's-1', totals: {} } };
const view = (...lines: ChatLine[]): ChatView => readChat('x', lines)!;

it('builds a conversation from its lines', () => {
  const v = view(
    open,
    ask,
    { t: 'prompt', at: 3, text: 'You are the editor' },
    session,
    { t: 'step', at: 4, text: 'Claude is looking at the footage', detail: '1.jpg' },
    { t: 'say', at: 5, text: 'Done' },
    { t: 'offer', at: 6, changes: 2 },
    end('done'),
    { ...ask, text: 'And the end?' },
    end('lost', 0.25),
    { t: 'setup', at: 9, part: 'music' },
  );
  expect(v).toMatchObject({ title: 'Shorter taxi', at: 9, cost: 0.75, on: false, lost: true });
  expect(v.count).toBe(11);
  expect(v.items.map((x) => [x.n, x.t])).toEqual([
    [1, 'ask'],
    [4, 'step'],
    [5, 'say'],
    [6, 'offer'],
    [7, 'end'],
    [8, 'ask'],
    [9, 'end'],
    [10, 'setup'],
  ]);
  expect(v.items[0]).toMatchObject({ prompt: 2 });
  expect(view(open, ask, end('lost'), ask, session).lost).toBe(false);
  expect(readChat('x', [ask])).toBeNull();
  expect(readChat('x', [])).toBeNull();
});

it('follows what the server tells, and knows when it missed something', () => {
  let v: ChatView | null = view(open, ask);
  const at = { flight: 'f', id: 'x' };
  v = follow(v, { ...at, n: 2, from: 0, text: 'The ta' });
  v = follow(v!, { ...at, n: 2, from: 6, text: 'xi' });
  expect(v?.partial).toBe('The taxi');
  expect(follow(v!, { ...at, n: 2, from: 0, text: 'The ta' })).toBe(v); // told twice
  expect(follow(v!, { ...at, n: 2, from: 4, text: 'taxi is' })?.partial).toBe('The taxi is');
  expect(follow(v!, { ...at, n: 2, from: 20, text: 'x' })).toBeNull();
  expect(follow(v!, { ...at, n: 5, line: ask })).toBeNull();
  expect(follow(v!, { ...at, n: 1, line: ask })).toBe(v);
  expect(follow(v!, { ...at, n: 2, line: session })?.partial).toBe('The taxi');
  v = follow(v!, { ...at, n: 2, line: { t: 'say', at: 5, text: 'The taxi is long' } });
  expect(v).toMatchObject({ partial: '', count: 3 });
});

it('reads a field while it is being written', () => {
  const whole = JSON.stringify({ say: 'A “quote", a\nline and é', ops: [] });
  const names = ['say', 'story'];
  let last = '';
  for (let n = 0; n <= whole.length; n++) {
    const now = fieldSoFar(whole.slice(0, n), names);
    expect(now.startsWith(last)).toBe(true);
    last = now;
  }
  expect(last).toBe('A “quote", a\nline and é');
  expect(fieldSoFar('{"story":"\\u00e9\\u00', names)).toBe('é');
  expect(fieldSoFar('{"ops":[]', names)).toBe('');
  expect(fieldSoFar('{"say":"\\q', names)).toBe('');
});

it('never takes an option for a session, and keeps the end of a long transcript', () => {
  for (const id of ['--dangerously-skip-permissions', '', 'a b', '../x', '-r'])
    expect(sessionSchema.safeParse({ id, totals: {} }).success, id).toBe(false);
  expect(chatLineSchema.safeParse({ t: 'open', at: 1, kind: 'shell' }).success).toBe(false);
  expect(chatLineSchema.safeParse({ t: 'setup', at: 1, part: 'git' }).success).toBe(false);
  const v = view(open, ask, { t: 'say', at: 3, text: 'Yes' }, end('done'), {
    t: 'ask',
    at: 4,
    by: 'studio',
    text: 'Refused',
  });
  expect(transcript(v)).toBe('PILOT: Shorter taxi\n\nCLAUDE: Yes\n\nSTUDIO: Refused');
  expect(transcript(v, 7)).toBe('…Refused');
});

it('joins a question of Claude’s with its answer', () => {
  const q: Extract<ChatLine, { t: 'permit' }> = {
    ...{ t: 'permit', at: 3, id: 'q', ability: 'web' },
    ...{ text: 'Claude wants', detail: 'x' },
  };
  const v = view(open, ask, q, { ...q, id: 'r' }, { t: 'permitted', at: 4, id: 'q', how: 'once' });
  expect(v.items.slice(1)).toMatchObject([
    { t: 'permit', id: 'q', how: 'once' },
    { t: 'permit', id: 'r', how: null },
  ]);
  expect(v.count).toBe(5);
  expect(chatLineSchema.safeParse({ ...q, ability: 'shell' }).success).toBe(false);
});
