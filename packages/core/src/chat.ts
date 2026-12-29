import { z } from 'zod';
import { SETUPS, type SetupId } from './api';
import { ABILITIES, CHAT_KINDS, PERMITS, type Ability, type ChatKind, type Permit } from './may';

/** Conversations whose replies may propose changes to the film, its highlight and its Shorts. */
export const mayPropose = (k: ChatKind): boolean =>
  ['cut', 'note', 'critic', 'question', 'shorts', 'highlight'].includes(k);
/** The page the user writes from, when it is not about the film itself: what "it" means there. */
export const LOOKING = ['shorts', 'highlight'] as const;
export type Looking = (typeof LOOKING)[number];

export const CHAT_TEXT = 4000;
const at = z.number();
const totals = z.record(
  z.string(),
  z.object({
    inputTokens: z.number(),
    outputTokens: z.number(),
    cacheReadInputTokens: z.number(),
    cacheCreationInputTokens: z.number(),
    costUSD: z.number(),
  }),
);
/** The id is handed to a program as an argument, and the file may come from elsewhere: never an option. */
export const sessionSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][\w-]{0,79}$/),
  totals,
});
/** A conversation with Claude, kept in the flight's folder as one JSON line per thing that happened. */
export const chatLineSchema = z.discriminatedUnion('t', [
  /** `home`: the folder Claude Code knows the session by. A shot plan is made before its flight exists. */
  z.object({
    t: z.literal('open'),
    at,
    kind: z.enum(CHAT_KINDS),
    title: z.string(),
    home: z.enum(['flight', 'next']),
  }),
  z.object({ t: z.literal('ask'), at, by: z.enum(['you', 'studio']), text: z.string() }),
  z.object({ t: z.literal('prompt'), at, text: z.string() }),
  z.object({ t: z.literal('session'), at, session: sessionSchema }),
  z.object({ t: z.literal('say'), at, text: z.string() }),
  z.object({ t: z.literal('step'), at, text: z.string(), detail: z.string().default('') }),
  z.object({ t: z.literal('offer'), at, changes: z.number() }),
  /** The pilot asked for a missing part, and the app installs it. */
  z.object({ t: z.literal('setup'), at, part: z.enum(SETUPS) }),
  /** Claude asks whether it may do something, and what the pilot said. `late`: nothing, for too long. */
  z.object({
    t: z.literal('permit'),
    at,
    id: z.string(),
    ability: z.enum(ABILITIES),
    text: z.string(),
    detail: z.string(),
  }),
  z.object({ t: z.literal('permitted'), at, id: z.string(), how: z.enum([...PERMITS, 'late']) }),
  z.object({
    t: z.literal('end'),
    at,
    state: z.enum(['done', 'failed', 'stopped', 'lost']),
    error: z.string().default(''),
    cost: z.number(),
    tokens: z.number(),
  }),
]);
export type ChatLine = z.infer<typeof chatLineSchema>;

/** One thing to show. `n` is its line in the file. `prompt` is the line of the whole request. */
export type ChatItem = { readonly n: number; readonly at: number } & (
  | {
      readonly t: 'ask';
      readonly by: 'you' | 'studio';
      readonly text: string;
      readonly prompt: number | null;
    }
  | { readonly t: 'say'; readonly text: string }
  | { readonly t: 'step'; readonly text: string; readonly detail: string }
  | { readonly t: 'offer'; readonly changes: number }
  | { readonly t: 'setup'; readonly part: SetupId }
  | {
      readonly t: 'permit';
      readonly id: string;
      readonly ability: Ability;
      readonly text: string;
      readonly detail: string;
      /** Null until it is answered. */
      readonly how: Permit | 'late' | null;
    }
  | {
      readonly t: 'end';
      readonly state: 'done' | 'failed' | 'stopped' | 'lost';
      readonly error: string;
      readonly cost: number;
      readonly tokens: number;
    }
);
export interface ChatSummary {
  readonly id: string;
  readonly kind: ChatKind;
  readonly title: string;
  /** When something last happened. */
  readonly at: number;
  readonly cost: number;
  /** Claude is working on it, or it waits for its turn. */
  readonly on: boolean;
  /** Claude Code no longer has the session: only a new one can go on. */
  readonly lost: boolean;
}
export interface ChatView extends ChatSummary {
  readonly items: readonly ChatItem[];
  /** Earlier things left out of `items`. */
  readonly left: number;
  /** Lines read so far, and the answer being written after them. */
  readonly count: number;
  readonly partial: string;
}
/** What the server tells open pages about a conversation: a new line, or more of the answer being written. */
export type ChatEvent = { readonly flight: string; readonly id: string; readonly n: number } & (
  { readonly line: ChatLine } | { readonly from: number; readonly text: string }
);

export function addLine(v: ChatView, line: ChatLine): ChatView {
  const n = v.count;
  // Whatever comes after the answer being written replaces it; the session's running totals say nothing.
  const partial = line.t === 'session' ? v.partial : '';
  const next = { ...v, count: n + 1, at: Math.max(v.at, line.at), partial };
  const add = (item: ChatItem) => ({ ...next, items: [...v.items, item] });
  switch (line.t) {
    case 'open':
      return { ...next, kind: line.kind, title: line.title };
    case 'ask':
      return { ...add({ n, prompt: null, ...line }), on: true };
    case 'prompt': {
      const i = v.items.findLastIndex((x) => x.t === 'ask');
      return {
        ...next,
        items: v.items.map((x, j) => (j === i && x.t === 'ask' ? { ...x, prompt: n } : x)),
      };
    }
    case 'session':
      return { ...next, lost: false };
    case 'say':
    case 'step':
    case 'offer':
    case 'setup':
      return add({ n, ...line });
    case 'permit':
      return add({ n, how: null, ...line });
    case 'permitted':
      return {
        ...next,
        items: v.items.map((x) =>
          x.t === 'permit' && x.id === line.id ? { ...x, how: line.how } : x,
        ),
      };
    case 'end':
      return {
        ...add({ n, ...line }),
        on: false,
        lost: line.state === 'lost' || v.lost,
        cost: v.cost + line.cost,
      };
  }
}

/** The conversation in these lines; null when they are not one. */
export function readChat(id: string, lines: readonly ChatLine[]): ChatView | null {
  if (lines[0]?.t !== 'open') return null;
  const empty: ChatView = {
    id,
    kind: lines[0].kind,
    title: lines[0].title,
    at: lines[0].at,
    cost: 0,
    on: false,
    lost: false,
    items: [],
    left: 0,
    count: 0,
    partial: '',
  };
  return lines.reduce(addLine, empty);
}

/** The view after an event; null when something in between was missed and it must be read again. */
export function follow(v: ChatView, e: ChatEvent): ChatView | null {
  if (e.n < v.count) return v;
  if (e.n > v.count) return null;
  if ('line' in e) return addLine(v, e.line);
  if (e.from > v.partial.length) return null;
  return e.from + e.text.length <= v.partial.length
    ? v
    : { ...v, partial: v.partial.slice(0, e.from) + e.text };
}

/** The conversation in words, newest kept, for a new session that has to go on from it. */
export function transcript(v: ChatView, most = 24_000): string {
  const text = v.items
    .flatMap((x) =>
      x.t === 'ask'
        ? [`${x.by === 'you' ? 'PILOT' : 'STUDIO'}: ${x.text}`]
        : x.t === 'say'
          ? [`CLAUDE: ${x.text}`]
          : [],
    )
    .join('\n\n');
  return text.length > most ? `…${text.slice(-most)}` : text;
}

/**
 * The start of a text field in JSON that is still being written, so an answer in a fixed form can be read
 * as it arrives.
 */
export function fieldSoFar(json: string, names: readonly string[]): string {
  const start = new RegExp(`^\\s*\\{\\s*"(?:${names.join('|')})"\\s*:\\s*"`).exec(json);
  if (!start) return '';
  let end = start[0].length;
  while (end < json.length && json[end] !== '"') {
    const size = json[end] !== '\\' ? 1 : json[end + 1] === 'u' ? 6 : 2;
    if (end + size > json.length) break;
    end += size;
  }
  try {
    return JSON.parse(`"${json.slice(start[0].length, end)}"`) as string;
  } catch {
    return '';
  }
}
