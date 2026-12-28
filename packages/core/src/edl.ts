import { z } from 'zod';
import { LEAST_SHOT, shotsOf } from './bookends';

const noteSchema = z.looseObject({ at: z.number(), text: z.string(), for: z.number().optional() });

/** One clip of the cut: `in` and `out` are seconds of the take's video. The edit engine's format. */
export const clipSchema = z.looseObject({
  /** Ours, for the editor; the edit engine ignores it, like `why`. */
  id: z.string().optional(),
  why: z.string().optional(),
  seg: z.string().min(1),
  in: z.number().min(0),
  out: z.number().min(0),
  phase: z.string().optional(),
  title: z.string().optional(),
  sub: z.string().optional(),
  pip: z.enum(['auto', 'on', 'off']).optional(),
  speed: z.number().min(1).max(12).optional(),
  notes: z.array(noteSchema).optional(),
});
const bookendSchema = z.looseObject({
  seg: z.string().min(1),
  in: z.number().min(0),
  out: z.number().min(0),
  title: z.string().min(1),
  sub: z.string().optional(),
  titleAt: z.enum(['top', 'middle', 'bottom']).optional(),
});
/** Keys we don't edit (beds, phases, ambient…) are kept as they are. */
export const edlSchema = z.looseObject({
  logo: z.boolean().optional(),
  intro: bookendSchema,
  clips: z.array(clipSchema),
  outro: bookendSchema,
  dropShots: z.array(z.string()).optional(),
});

export type Edl = z.infer<typeof edlSchema>;
export type Clip = z.infer<typeof clipSchema> & { id: string };
export type Bookend = z.infer<typeof bookendSchema>;
/** A cut being edited: the file, with an id on every clip. */
export interface Cut {
  [key: string]: unknown;
  logo?: boolean | undefined;
  intro: Bookend;
  clips: Clip[];
  outro: Bookend;
  dropShots?: string[] | undefined;
}

/** Gives every clip a stable id, so edits and proposals can name it. */
export function withIds(edl: Edl): Cut {
  const used = new Set<string>();
  let n = edl.clips.length;
  const clips = edl.clips.map((c, i): Clip => {
    let id = c.id ?? `c${i + 1}`;
    while (used.has(id)) id = `c${++n}`;
    used.add(id);
    return { ...c, id };
  });
  return { ...edl, clips };
}

export const nextId = (cut: Cut): string =>
  `c${Math.max(0, ...cut.clips.map((c) => Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0))) + 1}`;
export const clipSeconds = (c: { in: number; out: number; speed?: number | undefined }): number =>
  Math.max(0, c.out - c.in) / (c.speed ?? 1);

export const MIN_CLIP = 1;
/** A second on the screen: a clip played faster needs more footage for it. */
const shortest = (c: { speed?: number | undefined }) => MIN_CLIP * (c.speed ?? 1);
const r1 = (n: number) => Math.round(n * 100) / 100;

const change = (cut: Cut, id: string, f: (c: Clip) => Clip): Cut => ({
  ...cut,
  clips: cut.clips.map((c) => (c.id === id ? f(c) : c)),
});

/** Moves one edge, keeping at least a second and staying inside the take. */
export function trim(
  cut: Cut,
  id: string,
  edge: 'in' | 'out',
  to: number,
  takeLength = Infinity,
): Cut {
  return change(cut, id, (c) =>
    edge === 'in'
      ? { ...c, in: r1(Math.max(0, Math.min(to, c.out - shortest(c)))) }
      : { ...c, out: r1(Math.min(takeLength, Math.max(to, c.in + shortest(c)))) },
  );
}

/** Splits at a time of the take. Titles stay with the first half; notes and a picture go where they fall. */
export function split(cut: Cut, id: string, at: number): Cut {
  const i = cut.clips.findIndex((c) => c.id === id);
  const c = cut.clips[i];
  if (!c || Math.min(at - c.in, c.out - at) < shortest(c) - 0.01) return cut;
  const { title: _title, sub: _sub, notes, ...rest } = c;
  const first: Clip = { ...c, out: r1(at) };
  const second: Clip = { ...rest, id: nextId(cut), in: r1(at) };
  if (notes) {
    first.notes = notes.filter((n) => n.at < at);
    second.notes = notes.filter((n) => n.at >= at);
  }
  const still = z.looseObject({ from: z.number().default(0.8) }).safeParse(c['still']);
  if (still.success) {
    // Its times count from the start of its clip, on the screen.
    const gone = (at - c.in) / (c.speed ?? 1);
    if (still.data.from < gone) delete second['still'];
    else {
      delete first['still'];
      const { from, to } = still.data;
      second['still'] = {
        ...still.data,
        from: r1(from - gone),
        ...(typeof to === 'number' ? { to: r1(to - gone) } : {}),
      };
    }
  }
  return { ...cut, clips: [...cut.clips.slice(0, i), first, second, ...cut.clips.slice(i + 1)] };
}

export const removeClip = (cut: Cut, id: string): Cut => ({
  ...cut,
  clips: cut.clips.filter((c) => c.id !== id),
});
export const patchClip = (cut: Cut, id: string, patch: Partial<Clip>): Cut =>
  change(cut, id, (c) => tidy({ ...c, ...patch, id }));

/** Puts a clip after another one, or first when `after` is null. */
export function insertAfter(cut: Cut, clip: Clip, after: string | null): Cut {
  const clips = cut.clips.filter((c) => c.id !== clip.id);
  if (after === 'intro') after = null;
  const i = after === null ? 0 : clips.findIndex((c) => c.id === after) + 1;
  // An anchor that is gone: at the end, never silently first.
  const at = after !== null && i === 0 ? clips.length : i;
  return { ...cut, clips: [...clips.slice(0, at), clip, ...clips.slice(at)] };
}

export function moveBy(cut: Cut, id: string, step: -1 | 1): Cut {
  const i = cut.clips.findIndex((c) => c.id === id);
  const c = cut.clips[i];
  const other = cut.clips[i + step];
  if (!c || !other) return cut;
  const clips = [...cut.clips];
  clips[i] = other;
  clips[i + step] = c;
  return { ...cut, clips };
}

/** Drops keys set to undefined, so the file stays clean. */
function tidy(c: Clip): Clip {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as Clip;
}

export interface BestTake {
  readonly id: string;
  readonly seg: string;
  readonly t0: number;
  readonly t1: number;
  readonly title: string;
}
export interface Problem {
  readonly clip: string | null;
  readonly text: string;
  readonly take?: string;
}

/** The parts of the flight a film goes through, as the strip at the top of the picture counts them. */
export function phasesOf(cut: Cut): string[] {
  const named = z.array(z.string()).safeParse(cut['phases']);
  return named.success ? named.data : [...new Set(cut.clips.flatMap((c) => c.phase || []))];
}

const isTaxi = (c: Clip, phase: string | undefined) =>
  c['taxi'] === true || /taxi/i.test(phase ?? '');

/**
 * The edit engine's own rules, checked at once while editing. The engine has the last word (it also
 * looks at the picture), but nothing found here would get past it.
 */
export function checkCut(
  cut: Cut,
  takes: Readonly<Record<string, number>>,
  best: readonly BestTake[],
): Problem[] {
  const out: Problem[] = [];
  const range = (
    c: { seg: string; in: number; out: number; speed?: number | undefined },
    clip: string | null,
    name: string,
  ) => {
    const length = takes[c.seg];
    if (length === undefined) out.push({ clip, text: `${name}: there is no take called ${c.seg}` });
    else if (c.out > length + 0.5)
      out.push({
        clip,
        text: `${name}: it runs past the end of the take (${length.toFixed(0)} s)`,
      });
    if (clipSeconds(c) < MIN_CLIP) out.push({ clip, text: `${name}: it is shorter than a second` });
  };
  for (const [key, name] of [
    ['intro', 'Intro'],
    ['outro', 'Outro'],
  ] as const) {
    const shots = shotsOf(cut, key);
    // One plain shot. Else it only stands in for the others, and the film doesn't show it.
    if (!shots.length) range({ ...cut[key], speed: 1 }, null, name);
    shots.forEach((s, i) => {
      range(s, null, `${name}, shot ${i + 1}`);
      if (s.out - s.in >= MIN_CLIP && s.out - s.in < LEAST_SHOT)
        out.push({ clip: null, text: `${name}, shot ${i + 1}: it is too short for its dissolves` });
    });
  }
  if (cut.clips.length === 0)
    out.push({ clip: null, text: 'The cut has no clips between the intro and the outro' });
  let phase: string | undefined;
  for (const c of cut.clips) {
    phase = c.phase ?? phase;
    range(c, c.id, c.title ?? c.phase ?? 'Clip');
    if ((c.speed ?? 1) > 1 && !isTaxi(c, phase))
      out.push({ clip: c.id, text: 'Only taxi may be sped up. Cut the dead time out instead' });
  }
  const dropped = new Set(cut.dropShots ?? []);
  const ends = (['intro', 'outro'] as const)
    .filter((key) => !shotsOf(cut, key).length)
    .map((key) => cut[key]);
  for (const b of best) {
    if (dropped.has(b.id)) continue;
    const parts = [...ends, ...cut.clips].filter(
      (c) => c.seg === b.seg && Math.min(c.out, b.t1) > Math.max(c.in, b.t0),
    );
    const fast = parts.some((c) => ((c as Partial<Clip>).speed ?? 1) !== 1);
    const kept = parts.reduce((a, c) => a + Math.min(c.out, b.t1) - Math.max(c.in, b.t0), 0);
    if (fast || kept < b.t1 - b.t0 - 1)
      out.push({
        clip: parts.length ? ((parts[0] as Partial<Clip>).id ?? null) : null,
        take: b.id,
        text: `Your shot "${b.title}" must stay whole and in real time, or be let go`,
      });
  }
  return out;
}

export const letGo = (cut: Cut, takeId: string): Cut => ({
  ...cut,
  dropShots: [...new Set([...(cut.dropShots ?? []), takeId])],
});
