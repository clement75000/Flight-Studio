import { z } from 'zod';
import type { Cut } from './edl';
import {
  boxSchema,
  MOST_SHORT_SHOTS,
  shortEnd,
  shortPostSchema,
  shortProblems,
  shortSeconds,
  shortShotSchema,
  withEnd,
  type Short,
  type ShortClip,
  type ShortProblem,
  type ShortTake,
} from './shorts';

/** Changes to the Shorts that Claude proposes in a conversation. None is made until it is accepted. */

const of = { short: z.string(), why: z.string() };
/** What Claude may answer: a Short and a shot by their ids. Where the aircraft is, is read from pictures. */
export const shortOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('change'), ...of, shot: z.string(), set: shortShotSchema.partial() }),
  z.object({ op: z.literal('remove'), ...of, shot: z.string() }),
  z.object({ op: z.literal('move'), ...of, shot: z.string(), after: z.string().nullable() }),
  z.object({ op: z.literal('add'), ...of, after: z.string().nullable(), set: shortShotSchema }),
  /** The Short as a whole: the words to post it with, its music and its end screen. */
  z.object({
    op: z.literal('about'),
    ...of,
    set: shortPostSchema.extend({ music: z.boolean(), branding: z.boolean() }).partial(),
  }),
]);
export type ShortOp = z.infer<typeof shortOpSchema>;
/** The same as it waits for the user. `box`: where the aircraft is in a shot that shows other footage. */
export const shortChangeSchema = z.object({
  op: shortOpSchema,
  box: boxSchema.nullable().optional(),
});
export type ShortChange = z.infer<typeof shortChangeSchema>;

const nextShot = (s: Short): string =>
  `s${Math.max(0, ...s.clips.map((c) => Number(/^s(\d+)$/.exec(c.id)?.[1] ?? 0))) + 1}`;
function put(s: Short, clip: ShortClip, after: string | null): Short {
  const clips = s.clips.filter((c) => c.id !== clip.id);
  const i = clips.findIndex((c) => c.id === after) + 1;
  // A shot that is gone: at the end, never silently first.
  const at = after !== null && i === 0 ? clips.length : i;
  return { ...s, clips: [...clips.slice(0, at), clip, ...clips.slice(at)] };
}
/** Sets only what is given. */
const over = <T extends object>(was: T, set: { [K in keyof T]?: T[K] | undefined }): T => ({
  ...was,
  ...Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)),
});

/** Makes one change. One about another Short, or a shot that is gone, changes nothing. */
export function applyShortChange(s: Short, { op, box }: ShortChange): Short {
  if (op.short !== s.id) return s;
  switch (op.op) {
    case 'about':
      return over(s, op.set);
    case 'add':
      // One too many would make the whole file unreadable.
      return s.clips.length >= MOST_SHORT_SHOTS
        ? s
        : put(s, { ...op.set, id: nextShot(s), box: box ?? null }, op.after);
    case 'remove':
      return { ...s, clips: s.clips.filter((c) => c.id !== op.shot) };
    case 'move': {
      const c = s.clips.find((x) => x.id === op.shot);
      return c && op.after !== op.shot ? put(s, c, op.after) : s;
    }
    case 'change':
      return {
        ...s,
        clips: s.clips.map((c) => (c.id === op.shot ? over(c, { ...op.set, box }) : c)),
      };
  }
}

/** Where to look at a change: before it for what is taken out. Null: it is about the Short as a whole. */
export interface ShortSeen {
  readonly side: 'before' | 'after';
  readonly short: string;
  readonly shot: string | null;
}
/** Makes the changes in order. Shots added at one place keep the order given. */
function made(list: readonly Short[], changes: readonly ShortChange[]) {
  const last = new Map<string, string>();
  const seen: ShortSeen[] = [];
  let now = [...list];
  for (const change of changes) {
    const { op } = change;
    const s = now.find((x) => x.id === op.short);
    let next = change;
    let shot = op.op === 'about' || op.op === 'add' ? null : op.shot;
    if (op.op === 'add' && s) {
      const place = JSON.stringify([op.short, op.after]);
      next = { ...change, op: { ...op, after: last.get(place) ?? op.after } };
      if (s.clips.length < MOST_SHORT_SHOTS) {
        shot = nextShot(s);
        last.set(place, shot);
      }
    }
    now = now.map((x) => applyShortChange(x, next));
    seen.push({ side: op.op === 'remove' ? 'before' : 'after', short: op.short, shot });
  }
  // What one change shows may be taken out by another.
  const left = new Set(now.flatMap((s) => s.clips.map((c) => `${s.id} ${c.id}`)));
  return {
    list: now,
    seen: seen.map((x): ShortSeen =>
      x.shot !== null && !left.has(`${x.short} ${x.shot}`) ? { ...x, side: 'before' } : x,
    ),
  };
}
export const applyShortChanges = (
  list: readonly Short[],
  changes: readonly ShortChange[],
): Short[] => made(list, changes).list;
export const shortsSeenAt = (
  list: readonly Short[],
  changes: readonly ShortChange[],
): ShortSeen[] => made(list, changes).seen;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const changesShorts = (list: readonly Short[], change: ShortChange): boolean =>
  list.some((s) => !same(applyShortChange(s, change), s));

/** The shot as the change leaves it, when it shows footage in which nobody has looked for the aircraft. */
export function toFrame(list: readonly Short[], { op }: ShortChange): ShortClip | null {
  const s = list.find((x) => x.id === op.short);
  if (!s) return null;
  if (op.op === 'add')
    return op.set.layout === 'full' ? { ...op.set, id: nextShot(s), box: null } : null;
  const was = op.op === 'change' ? s.clips.find((c) => c.id === op.shot) : undefined;
  if (op.op !== 'change' || !was) return null;
  const to: ShortClip = { ...over(was, op.set), box: null };
  const other =
    to.seg !== was.seg || to.in < was.in || to.out > was.out || to.layout !== was.layout;
  return to.layout === 'full' && other ? to : null;
}

/** How long a Short lasts with its end screen, and what is wrong with it. */
export function checkShort(
  s: Short,
  takes: readonly ShortTake[],
  film: Cut | null,
): { seconds: number; problems: ShortProblem[] } {
  const seconds = shortSeconds(withEnd(s, shortEnd(s, takes, film)), takes);
  return { seconds, problems: shortProblems(s, takes, seconds) };
}
/** What each change would bring that was not wrong before, each taken alone. */
export function reviewShortChanges(
  list: readonly Short[],
  changes: readonly ShortChange[],
  takes: readonly ShortTake[],
  film: Cut | null,
): ShortProblem[][] {
  // By the shot itself: its number is another one when a shot is added or moved.
  const found = (s: Short) =>
    checkShort(s, takes, film).problems.map((p) => ({
      p,
      key: `${p.clip === null ? '' : (s.clips[p.clip]?.id ?? '')} ${p.text}`,
    }));
  return changes.map((change) => {
    const s = list.find((x) => x.id === change.op.short);
    if (!s) return [];
    const had = new Set(found(s).map((x) => x.key));
    return found(applyShortChange(s, change)).flatMap(({ p, key }) => (had.has(key) ? [] : [p]));
  });
}

const s1 = (n: number) => `${Math.round(n * 10) / 10} s`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const WORDS = { title: 'title', sub: 'second line', text: 'caption' } as const;
/** One change in plain words, without the name of the Short. */
export function describeShortChange(list: readonly Short[], { op }: ShortChange): string {
  const s = list.find((x) => x.id === op.short);
  const n = (shot: string) => (s?.clips.findIndex((c) => c.id === shot) ?? -1) + 1;
  const name = (shot: string) => (n(shot) ? `shot ${n(shot)}` : 'a shot that is gone');
  const after = (shot: string | null) =>
    shot === null ? 'to the start' : n(shot) ? `after shot ${n(shot)}` : 'at the end';
  switch (op.op) {
    case 'remove':
      return `Remove ${name(op.shot)}`;
    case 'move':
      return `Move ${name(op.shot)} ${after(op.after)}`;
    case 'add': {
      const says = op.set.title || op.set.text || op.set.sub;
      return `Add ${clock(op.set.in)} to ${clock(op.set.out)}${says ? ` “${says}”` : ''} ${after(op.after)}`;
    }
    case 'about': {
      const { name: called, caption, tags, music, branding } = op.set;
      const parts = [
        called === undefined ? '' : `name it “${called}”`,
        caption === undefined ? '' : caption ? `text under it “${caption}”` : 'no text under it',
        tags === undefined ? '' : tags.length ? `tags ${tags.join(', ')}` : 'no tags',
        music === undefined ? '' : music ? 'with the music of the film' : 'without music',
        branding === undefined ? '' : branding ? 'with an end screen' : 'without an end screen',
      ].filter(Boolean);
      return `The whole Short: ${parts.join(', ') || 'no change'}`;
    }
    case 'change': {
      const c = s?.clips.find((x) => x.id === op.shot);
      const { in: from, out, seg, layout } = op.set;
      const parts: string[] = [];
      if (c && seg !== undefined && seg !== c.seg) parts.push('other footage');
      else if (c && (from !== undefined || out !== undefined)) {
        const d = (out ?? c.out) - (from ?? c.in) - (c.out - c.in);
        parts.push(
          Math.abs(d) < 0.05
            ? 'move its edges'
            : `${d < 0 ? 'shorten' : 'lengthen'} by ${s1(Math.abs(d))}`,
        );
      }
      if (layout !== undefined && layout !== c?.layout)
        parts.push(layout === 'split' ? 'show the app below the game' : 'show only the game');
      for (const k of ['title', 'sub', 'text'] as const) {
        const to = op.set[k];
        if (to !== undefined) parts.push(to ? `${WORDS[k]} “${to}”` : `no ${WORDS[k]}`);
      }
      const what = name(op.shot);
      return `${what[0]?.toUpperCase() ?? ''}${what.slice(1)}: ${parts.join(', ') || 'no change'}`;
    }
  }
}
