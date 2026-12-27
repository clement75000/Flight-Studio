import { z } from 'zod';
import { shiftOf, type ProfilePoint, type TakeEvidence } from './moments';

/** A frame of the footage: a take, and seconds into its video. */
export const frameSchema = z.object({ seg: z.string(), at: z.number().min(0) });
export type Frame = z.infer<typeof frameSchema>;

/** Under this many feet from its lowest to its highest point, a flight has no shape worth drawing. */
const FLAT = 300;
interface Length {
  readonly seg: string;
  readonly seconds: number;
}

/**
 * The altitude over everything filmed, take after take: `count` heights from 0 (the lowest) to 1 (the highest),
 * evenly apart in time. Empty when nothing is known or the aircraft stayed on the ground.
 */
export function outlineOf(
  takes: readonly Length[],
  points: readonly ProfilePoint[],
  count = 120,
): number[] {
  const heights = points.map((p) => p.alt);
  const low = Math.min(...heights);
  const high = Math.max(...heights);
  const total = takes.reduce((a, t) => a + t.seconds, 0);
  if (points.length < 2 || high - low < FLAT || total <= 0) return [];
  const starts = new Map<string, number>();
  let sum = 0;
  for (const t of takes) {
    starts.set(t.seg, sum);
    sum += t.seconds;
  }
  const line = points
    .flatMap((p) => {
      const start = starts.get(p.seg);
      return start === undefined ? [] : [{ t: start + p.t, alt: p.alt }];
    })
    .sort((a, b) => a.t - b.t);
  const raw = Array.from({ length: count }, (_, i) => {
    const t = (total * i) / (count - 1);
    const after = line.findIndex((p) => p.t >= t);
    if (after === 0) return line[0]?.alt ?? low;
    const b = line[after];
    const a = line.at(after < 0 ? -1 : after - 1);
    if (!a || !b) return a?.alt ?? low;
    return a.alt + ((b.alt - a.alt) * (t - a.t)) / Math.max(0.001, b.t - a.t);
  });
  // Points are far apart in older logs. An aircraft turns its path in a curve, not a corner.
  return raw.map((_, i) => {
    const near = raw.slice(Math.max(0, i - 2), i + 3);
    const mean = near.reduce((a, x) => a + x, 0) / near.length;
    return Math.round(((mean - low) / (high - low)) * 1000) / 1000;
  });
}

/** Shot Director's moves that show the whole aircraft with the land behind it, the best first. */
const WHOLE = [
  /wingman/i,
  /side arc/i,
  /front quarter/i,
  /flyby|flypast/i,
  /overtake/i,
  /orbit/i,
  /rear quarter/i,
  /silhouette|tail chase|pull back/i,
];
/** High enough to be on its way, low enough to see where. */
const SCENIC = { from: 2500, to: 20_000 };

/** The frame that stands for a flight, until the user chooses one: a shot of the whole aircraft in the air. */
export function coverOf(
  evidence: readonly TakeEvidence[],
  clips: readonly { readonly seg: string; readonly in: number; readonly out: number }[],
): Frame | null {
  const shots = evidence.flatMap((e) =>
    e.shots.flatMap((s) => {
      const rank = WHOLE.findIndex((w) => w.test(s.what));
      const at = (s.t0 + s.t1) / 2 + shiftOf(e.mark);
      if (rank < 0 || s.kind === 'view' || at < 0 || at >= e.duration) return [];
      const alt = s.alt ?? 0;
      const seg = e.mark.step;
      const used = clips.some((c) => c.seg === seg && c.in <= at && c.out >= at);
      const scenic = alt >= SCENIC.from && alt <= SCENIC.to;
      return [{ seg, at, score: WHOLE.length - rank + (used ? 20 : 0) + (scenic ? 10 : 0) }];
    }),
  );
  const best = shots.sort((a, b) => b.score - a.score)[0];
  if (best) return { seg: best.seg, at: best.at };
  const longest = [...evidence].sort((a, b) => b.duration - a.duration)[0];
  return longest ? { seg: longest.mark.step, at: longest.duration * 0.4 } : null;
}
