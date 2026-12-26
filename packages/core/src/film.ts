import { z } from 'zod';
import type { Bookend, Clip, Cut } from './edl';

/** When the camera changes in each take, in its seconds, as the edit engine found them. */
export type CameraChanges = Readonly<Record<string, readonly number[]>>;

/** A stretch of footage without a camera change: where it is on the film, and in the take. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly in: number;
  readonly out: number;
}
export interface Placed {
  readonly clip: Clip | Bookend;
  readonly id: string;
  readonly from: number;
  readonly to: number;
  /** What is shown of it. Empty: every shot in it is too short, so the engine leaves it out. */
  readonly parts: readonly Stretch[];
}

export const cameraOf = (
  takes: readonly { readonly seg: string; readonly camera: readonly number[] }[],
): CameraChanges => Object.fromEntries(takes.map((t) => [t.seg, t.camera]));

const FPS = 30;
const list = z.array(z.number()).catch([]);
/** Timing the edit engine reads from the edit list, with its own defaults. */
const timing = z.object({
  transition: z.number().catch(0.5),
  phaseTransition: z.number().catch(0.8),
  minShot: z.number().catch(1),
  cuts: z.record(z.string(), z.object({ add: list, skip: list }).catch({ add: [], skip: [] })),
});
interface Range {
  readonly in: number;
  readonly out: number;
}
interface Shot extends Range {
  readonly item: number;
  readonly seg: string;
  readonly speed: number;
  readonly phase: string | undefined;
  readonly end: boolean;
}

const inside = (changes: readonly number[], c: Range) =>
  changes.filter((t) => t > c.in + 0.02 && t < c.out - 0.02);
const near = (a: number, b: number) => Math.abs(a - b) < 0.05;

/** The shots of a clip that last long enough. An open edge goes straight on in the next clip. */
function shotsOf(
  c: Range,
  changes: readonly number[],
  speed: number,
  min: number,
  open: { readonly start: boolean; readonly end: boolean },
): Range[] {
  const edges = [c.in, ...inside(changes, c), c.out];
  const kept: { in: number; out: number }[] = [];
  edges.slice(0, -1).forEach((a, i) => {
    const b = edges[i + 1] ?? a;
    const goesOn = (i === 0 && open.start) || (i === edges.length - 2 && open.end);
    const last = kept.at(-1);
    if ((b - a) / speed < min && !goesOn) return;
    if (last && Math.abs(last.out - a) < 1e-6) last.out = b;
    else kept.push({ in: a, out: b });
  });
  // Each part ends a frame before the next camera, so that it doesn't flash.
  const parts = kept.flatMap((k) => {
    const at = [k.in, ...inside(changes, k), k.out];
    return at.slice(0, -1).map((a, i): Range => {
      const b = at[i + 1] ?? a;
      return { in: a, out: changes.some((t) => Math.abs(t - b) < 0.5 / FPS) ? b - 1 / FPS : b };
    });
  });
  const long = parts.filter((p) => (p.out - p.in) / speed >= min);
  return long.length ? long : parts;
}

/**
 * Where every clip falls on the finished film, in seconds: the edit engine's own timing (`edit.mjs`), so
 * the page and the film agree. Clips overlap while one dissolves into the next, a camera change inside a
 * clip is a dissolve too, and shots under a second are left out. Neighbours meet in the middle of the
 * dissolve they share.
 */
export function layout(cut: Cut, camera: CameraChanges = {}): Placed[] {
  const rules = timing.parse({
    ...cut,
    cuts: z.record(z.string(), z.unknown()).catch({}).parse(cut['cuts']),
  });
  const items = [{ ...cut.intro, id: 'intro' }, ...cut.clips, { ...cut.outro, id: 'outro' }];
  const drawn = new Set(
    [cut.intro, cut.outro].filter((c) => c['drawn'] === true).map((c) => c.seg),
  );
  const changesOf = (seg: string): number[] => {
    if (drawn.has(seg)) return [];
    const { add, skip } = rules.cuts[seg] ?? { add: [], skip: [] };
    return [...(camera[seg] ?? []).filter((t) => !skip.some((x) => near(x, t))), ...add].sort(
      (a, b) => a - b,
    );
  };
  const changes = new Map(items.map((c) => [c.seg, changesOf(c.seg)]));

  let phase: string | undefined;
  const shots = items.flatMap((c, item): Shot[] => {
    const end = c.id === 'intro' || c.id === 'outro';
    const speed = !end && typeof c['speed'] === 'number' ? c['speed'] : 1;
    const prev = items[item - 1];
    const next = items[item + 1];
    let kept = shotsOf(c, changes.get(c.seg) ?? [], speed, rules.minShot, {
      start: prev?.seg === c.seg && near(prev.out, c.in),
      end: next?.seg === c.seg && near(next.in, c.out),
    });
    // The intro and the outro stay one shot: the longest.
    if (end && kept.length > 1)
      kept = [kept.reduce((a, b) => (b.out - b.in > a.out - a.in ? b : a))];
    if (kept.length && !end && typeof c['phase'] === 'string') phase = c['phase'];
    return kept.map((k) => ({ ...k, item, seg: c.seg, speed, phase, end }));
  });

  // Whole frames, as the engine counts them.
  const planned: { shot: Shot; in: number; out: number; n: number; join: number; at: number }[] =
    [];
  for (const shot of shots) {
    const prev = planned.at(-1);
    let start = Math.max(0, Math.round(shot.in * FPS) / FPS - 0.008);
    let n = Math.max(1, Math.floor(((shot.out - start) / shot.speed) * FPS + 0.01));
    const out = start + (n * shot.speed) / FPS;
    let join = 0;
    if (prev) {
      const was = prev.shot;
      const black = was.end || shot.end || was.phase !== shot.phase;
      const want = Math.round((black ? rules.phaseTransition : rules.transition) * FPS);
      join = Math.max(1, Math.min(want, Math.floor(0.4 * Math.min(prev.n, n))));
      // One that goes straight on starts earlier by the dissolve, so nothing is lost and none is seen.
      if (
        !black &&
        was.seg === shot.seg &&
        was.speed === 1 &&
        shot.speed === 1 &&
        near(prev.out, start) &&
        !changes.get(shot.seg)?.some((t) => t > prev.out - 0.02 && t < start + 0.02)
      ) {
        start -= join / FPS;
        n += join;
      }
    }
    planned.push({ shot, in: start, out, n, join, at: prev ? prev.at + prev.n - join : 0 });
  }

  const parts = planned.map((p, i) => {
    const head = p.join / 2 / FPS;
    const tail = (planned[i + 1]?.join ?? 0) / 2 / FPS;
    return {
      item: p.shot.item,
      from: p.at / FPS + head,
      to: (p.at + p.n) / FPS - tail,
      in: p.in + head * p.shot.speed,
      out: p.out - tail * p.shot.speed,
    };
  });
  let at = 0;
  return items.map((clip, i) => {
    const own = parts.filter((p) => p.item === i).map(({ item: _item, ...p }): Stretch => p);
    const from = own[0]?.from ?? at;
    at = own.at(-1)?.to ?? at;
    return { clip, id: clip.id, from, to: at, parts: own };
  });
}

/** How long the finished film lasts. */
export const filmSeconds = (cut: Cut, camera: CameraChanges = {}): number =>
  layout(cut, camera).at(-1)?.to ?? 0;

/** The part of a clip on the screen at a moment of the film. */
const partAt = (p: Placed, film: number): Stretch | undefined =>
  p.parts.find((x) => film < x.to) ?? p.parts.at(-1);
/** The moment of the take a clip shows at a moment of the film. */
export function takeTime(p: Placed, film: number): number {
  const part = partAt(p, film);
  if (!part) return p.clip.in;
  const speed = (part.out - part.in) / Math.max(1e-6, part.to - part.from);
  return part.in + (film - part.from) * speed;
}
