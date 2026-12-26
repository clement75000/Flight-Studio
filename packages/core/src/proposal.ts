import { z } from 'zod';
import { clipSchema, insertAfter, nextId, patchClip, removeClip, type Clip, type Cut } from './edl';

/** What Claude may set on a clip. A closed list: nothing else it writes reaches the cut. */
const editableSchema = clipSchema
  .pick({ in: true, out: true, phase: true, title: true, sub: true, pip: true, speed: true })
  .partial()
  .strip();

export const opSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('change'), clip: z.string(), set: editableSchema, why: z.string() }),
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
/** One way to do what the note asks: a set of changes that makes sense by itself. */
export const waySchema = z.object({
  title: z.string(),
  gives: z.string(),
  ops: z.array(opSchema).max(60),
});
export type Way = z.infer<typeof waySchema>;
/** Ways to choose from. None when nothing is to be changed, or it can't be done. */
export const proposalSchema = z.object({ say: z.string(), ways: z.array(waySchema).max(3) });
export type Proposal = z.infer<typeof proposalSchema>;
/** Reads a kept proposal, also one from before there were several ways. */
export function readProposal(data: unknown): Proposal | null {
  const now = proposalSchema.safeParse(data);
  if (now.success) return now.data;
  const old = z.object({ say: z.string(), ops: waySchema.shape.ops }).safeParse(data);
  if (!old.success) return null;
  const { say, ops } = old.data;
  return { say, ways: ops.length ? [{ title: '', gives: '', ops }] : [] };
}

export const findingSchema = z.object({
  clip: z.string().nullable(),
  level: z.enum(['serious', 'worth fixing', 'taste']),
  problem: z.string(),
  fix: z.string(),
});
export const critiqueSchema = z.object({
  verdict: z.string(),
  findings: z.array(findingSchema).max(20),
});
export type Critique = z.infer<typeof critiqueSchema>;

/** Applies one step. A step about a clip that is gone changes nothing. */
export function applyOp(cut: Cut, op: Op): Cut {
  const has = (id: string) => cut.clips.some((c) => c.id === id);
  switch (op.op) {
    case 'change':
      if (op.clip === 'intro' || op.clip === 'outro') {
        // The opening and the ending are one real-time shot each, and always have a title.
        const { in: from, out, title, sub } = op.set;
        const set = { in: from, out, title: title || undefined, sub };
        const given = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
        return { ...cut, [op.clip]: { ...cut[op.clip], ...given } };
      }
      return has(op.clip)
        ? patchClip(cut, op.clip, { ...(op.set as Partial<Clip>), why: op.why })
        : cut;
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

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** One step in plain words, for the list of proposed changes. */
export function describeOp(cut: Cut, op: Op): string {
  const name = (id: string | null) => {
    if (id === null || id === 'intro') return 'the opening';
    if (id === 'outro') return 'the ending';
    const c = cut.clips.find((x) => x.id === id);
    return c
      ? `“${c.title || c.phase || c.sub || `clip ${cut.clips.indexOf(c) + 1}`}”`
      : 'a clip that is gone';
  };
  switch (op.op) {
    case 'change': {
      const c =
        op.clip === 'intro' || op.clip === 'outro'
          ? { ...cut[op.clip], speed: 1 }
          : cut.clips.find((x) => x.id === op.clip);
      const parts: string[] = [];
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
