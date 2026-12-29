import { z } from 'zod';
import { MOST_SHOTS, shotRangeSchema, shotsOf } from './bookends';
import {
  checkCut,
  clipSchema,
  insertAfter,
  nextId,
  patchClip,
  removeClip,
  type BestTake,
  type Clip,
  type Cut,
  type Problem,
} from './edl';
import { calledIn } from './proposal-names';
import { shortChangeSchema, shortOpSchema } from './short-changes';
import { soundChangeSchema, soundOpSchema } from './sound-changes';

/** What Claude may set on a clip. A closed list: nothing else it writes reaches the cut. */
const editableSchema = clipSchema
  .pick({ in: true, out: true, phase: true, title: true, sub: true, pip: true, speed: true })
  .partial()
  .strip();

export const opSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('change'),
    clip: z.string(),
    set: editableSchema.extend({
      /** Only for an opening or an end screen that is made of several. */
      shots: z.array(shotRangeSchema).min(1).max(MOST_SHOTS).optional(),
    }),
    why: z.string(),
  }),
  z.object({ op: z.literal('remove'), clip: z.string(), why: z.string() }),
  z.object({
    op: z.literal('move'),
    clip: z.string(),
    after: z.string().nullable(),
    why: z.string(),
  }),
  z.object({
    op: z.literal('add'),
    after: z.string().nullable(),
    set: editableSchema.extend({ seg: z.string(), in: z.number().min(0), out: z.number().min(0) }),
    why: z.string(),
  }),
]);
export type Op = z.infer<typeof opSchema>;
const answer = {
  say: z.string(),
  /** Changes to the film. */
  ops: z.array(opSchema).max(60),
  /** The same to its highlight, which is a cut of its own. */
  highlight: z.array(opSchema).max(60).default([]),
};
/** What Claude answers in a conversation. */
export const answerSchema = z.object({
  ...answer,
  sounds: z.array(soundOpSchema).max(30).default([]),
  shorts: z.array(shortOpSchema).max(60).default([]),
});
/** What waits for the user. Older proposals have only changes to the film. */
export const proposalSchema = z.object({
  ...answer,
  sounds: z.array(soundChangeSchema).max(30).default([]),
  shorts: z.array(shortChangeSchema).max(60).default([]),
});
export type Proposal = z.infer<typeof proposalSchema>;
/** How many changes wait to the film itself: its cut and its sounds. */
export const changesToFilm = (p: Proposal | null | undefined): number =>
  p ? p.ops.length + p.sounds.length : 0;
/** How many wait in all, with those to the highlight and the Shorts. */
export const changesIn = (p: Proposal | null | undefined): number =>
  p ? changesToFilm(p) + p.highlight.length + p.shorts.length : 0;
/** The page of a flight on which the first of them is seen. */
export const pageOfChanges = (p: Proposal | null | undefined): string =>
  !p || changesToFilm(p) ? '/cut' : p.shorts.length ? '/shorts' : '/shorts?part=highlight';

export const findingSchema = z.object({
  clip: z.string().nullable(),
  level: z.enum(['serious', 'worth fixing', 'taste']),
  problem: z.string(),
  fix: z.string(),
  /** What mends it. Older critiques have none. */
  ops: z.array(opSchema).max(20).default([]),
});
export const critiqueSchema = z.object({
  verdict: z.string(),
  findings: z.array(findingSchema).max(20),
});
export type Critique = z.infer<typeof critiqueSchema>;

/** A new wording of the house style, until the user takes it or not. */
export const styleOfferSchema = z.object({ say: z.string(), style: z.string().max(4000) });
export type StyleOffer = z.infer<typeof styleOfferSchema>;
/** What the user asked for, accepted and rejected on one flight: what the house style is learned from. */
export const choiceSchema = z.object({
  at: z.number(),
  did: z.enum(['asked', 'accepted', 'rejected', 'learned']),
  what: z.string().default(''),
  why: z.string().default(''),
});
export type Choice = z.infer<typeof choiceSchema>;
/** Those since the house style was last looked at. */
export const newChoices = (all: readonly Choice[]): Choice[] =>
  all.slice(all.findLastIndex((c) => c.did === 'learned') + 1);
export const decided = (all: readonly Choice[]): number =>
  newChoices(all).filter((c) => c.did === 'accepted' || c.did === 'rejected').length;

/** Applies one step. A step about a clip that is gone changes nothing. */
export function applyOp(cut: Cut, op: Op): Cut {
  const has = (id: string) => cut.clips.some((c) => c.id === id);
  switch (op.op) {
    case 'change': {
      if (op.clip === 'intro' || op.clip === 'outro') {
        // The opening and the ending are in real time and always have a title: one shot, or several with a page.
        const { in: from, out, title, sub, shots } = op.set;
        const many = shotsOf(cut, op.clip).length > 0;
        const set = { ...(many ? {} : { in: from, out }), title: title || undefined, sub };
        const given = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
        const end = { ...cut[op.clip], ...given };
        return {
          ...cut,
          [op.clip]:
            many && shots ? { ...end, screen: { ...(end['screen'] as object), shots } } : end,
        };
      }
      if (!has(op.clip)) return cut;
      const { shots: _shots, ...set } = op.set;
      return patchClip(cut, op.clip, { ...(set as Partial<Clip>), why: op.why });
    }
    case 'remove':
      return removeClip(cut, op.clip);
    case 'move': {
      const c = cut.clips.find((x) => x.id === op.clip);
      return c && op.after !== op.clip ? insertAfter(cut, c, op.after) : cut;
    }
    case 'add':
      return insertAfter(
        cut,
        { ...(op.set as Omit<Clip, 'id'>), id: nextId(cut), why: op.why } as Clip,
        op.after,
      );
  }
}

/** The cut with the chosen steps applied, in order. Clips added at one place keep the order given. */
export function applyOps(cut: Cut, ops: readonly Op[]): Cut {
  const last = new Map<string | null, string>();
  return ops.reduce((now, op) => {
    if (op.op !== 'add') return applyOp(now, op);
    const anchor = op.after === 'intro' ? null : op.after;
    const id = nextId(now);
    const next = applyOp(now, { ...op, after: last.get(anchor) ?? anchor });
    last.set(anchor, id);
    return next;
  }, cut);
}

/** Which film shows a step, and at which clip. What is taken out is only in the film as it was. */
export interface Seen {
  readonly side: 'before' | 'after';
  readonly clip: string;
}
/** Where to look at each of the steps, when they are all applied. */
export function seenAt(cut: Cut, ops: readonly Op[]): Seen[] {
  const after = applyOps(cut, ops);
  const left = new Set(['intro', 'outro', ...after.clips.map((c) => c.id)]);
  return ops.map((op, i) => {
    // An added clip gets the first free name, as in applyOps.
    const clip = op.op === 'add' ? nextId(applyOps(cut, ops.slice(0, i))) : op.clip;
    return { side: op.op === 'remove' || !left.has(clip) ? 'before' : 'after', clip };
  });
}

/** What a cut shows, whatever the reasons given and the defaults spelled out. */
const shown = (cut: Cut): string =>
  JSON.stringify([
    cut.intro,
    cut.outro,
    cut.clips.map(({ why: _why, pip, speed, title, sub, ...c }) => ({
      ...c,
      pip: pip ?? 'auto',
      speed: speed ?? 1,
      title: title ?? '',
      sub: sub ?? '',
    })),
  ]);
/** Whether a step would change anything the viewer sees. */
export const changesFilm = (cut: Cut, op: Op): boolean => shown(applyOp(cut, op)) !== shown(cut);

/** The problems each step would bring into the cut, each taken alone. None is what one hopes for. */
export function reviewOps(
  cut: Cut,
  ops: readonly Op[],
  takes: Readonly<Record<string, number>>,
  best: readonly BestTake[],
): Problem[][] {
  const key = (p: Problem) => `${p.clip ?? ''} ${p.take ?? ''} ${p.take ? '' : p.text}`;
  const had = new Set(checkCut(cut, takes, best).map(key));
  return ops.map((op) => checkCut(applyOp(cut, op), takes, best).filter((p) => !had.has(key(p))));
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** One step in plain words, for the list of proposed changes. `called` names a clip without a title. */
export function describeOp(cut: Cut, op: Op, called?: (clip: Clip) => string): string {
  const name = (id: string | null) => calledIn(cut, id, called);
  switch (op.op) {
    case 'change': {
      const c =
        op.clip === 'intro' || op.clip === 'outro'
          ? { ...cut[op.clip], speed: 1 }
          : cut.clips.find((x) => x.id === op.clip);
      const parts: string[] = [];
      if (op.set.shots) parts.push('other shots');
      if (c && (op.set.in !== undefined || op.set.out !== undefined)) {
        const d =
          ((op.set.out ?? c.out) - (op.set.in ?? c.in) - (c.out - c.in)) /
          (op.set.speed ?? c.speed ?? 1);
        parts.push(
          Math.abs(d) < 0.5
            ? 'move its edges'
            : `${d < 0 ? 'shorten' : 'lengthen'} by ${Math.abs(d).toFixed(0)} s`,
        );
      }
      if (op.set.speed !== undefined) parts.push(`play at ×${op.set.speed}`);
      if (op.set.title !== undefined)
        parts.push(op.set.title ? `title “${op.set.title}”` : 'no title');
      if (op.set.sub !== undefined) parts.push('new caption');
      if (op.set.phase !== undefined) parts.push(`phase ${op.set.phase}`);
      if (op.set.pip !== undefined)
        parts.push(
          { on: 'show the app', off: 'hide the app', auto: 'app only when used' }[op.set.pip],
        );
      return `${name(op.clip)}: ${parts.join(', ') || 'no change'}`;
    }
    case 'remove':
      return `Remove ${name(op.clip)}`;
    case 'move':
      return `Move ${name(op.clip)} after ${name(op.after)}`;
    case 'add':
      return `Add ${mmss(op.set.in)} to ${mmss(op.set.out)}${op.set.title ? ` “${op.set.title}”` : ''} after ${name(op.after)}`;
  }
}

/** Undo and redo, as plain data. */
export interface History<T> {
  readonly past: readonly T[];
  readonly now: T;
  readonly future: readonly T[];
}
export const history = <T>(now: T): History<T> => ({ past: [], now, future: [] });
export const commit = <T>(h: History<T>, next: T): History<T> =>
  next === h.now ? h : { past: [...h.past.slice(-199), h.now], now: next, future: [] };
export function undo<T>(h: History<T>): History<T> {
  const last = h.past.at(-1);
  return last === undefined
    ? h
    : { past: h.past.slice(0, -1), now: last, future: [h.now, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  const [next, ...rest] = h.future;
  return next === undefined ? h : { past: [...h.past, h.now], now: next, future: rest };
}
