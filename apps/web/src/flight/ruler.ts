import { trim, type Bookend, type Clip, type Cut, type Placed } from '@flight-studio/core';

/** The sums behind the timeline: which times the ruler shows, what stays in sight, and where a clip lands. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
/** The least a time needs beside the next one, in pixels. */
const ROOM = 64;

/** The times written on the ruler, for a film of `total` seconds at `pps` pixels a second. */
export function times(total: number, pps: number): number[] {
  const step = STEPS.find((s) => s * pps >= ROOM) ?? 3600;
  const last = total - (ROOM * 0.6) / pps;
  return Array.from({ length: Math.max(1, Math.floor(last / step) + 1) }, (_, i) => i * step);
}

/** Where to scroll so that `x` is in sight: as it is when it is already, else with what comes next in view. */
export function keepInSight(x: number, left: number, wide: number): number {
  const edge = Math.min(40, wide / 8);
  if (x >= left + (left > 0 ? edge : 0) && x <= left + wide - edge) return left;
  return Math.max(0, x - wide / 4);
}

/** The cut between two clips nearest to a time of the film, for a clip dropped there. */
export function dropAt(placed: readonly Placed[], at: number): { after: string; at: number } {
  let best = { after: 'intro', at: placed[0]?.to ?? 0 };
  for (const c of placed.slice(0, -1))
    if (Math.abs(c.to - at) < Math.abs(best.at - at)) best = { after: c.id, at: c.to };
  return best;
}
/** Whether a clip dropped after another one ends up somewhere else. */
export function moves(cut: Cut, id: string, after: string): boolean {
  const i = cut.clips.findIndex((c) => c.id === id);
  return after !== id && after !== (cut.clips[i - 1]?.id ?? 'intro');
}

export type EdgeName = 'in' | 'out';
export const clipOf = (cut: Cut, id: string): Clip | Bookend | undefined =>
  id === 'intro' || id === 'outro' ? cut[id] : cut.clips.find((c) => c.id === id);
/** One edge of a clip moved as far as it goes. The opening and the ending have edges too. */
export function moveEdge(
  cut: Cut,
  id: string,
  edge: EdgeName,
  to: number,
  takeLength = Infinity,
): Cut {
  if (id !== 'intro' && id !== 'outro') return trim(cut, id, edge, to, takeLength);
  const c = cut[id];
  const at =
    edge === 'in'
      ? Math.max(0, Math.min(to, c.out - 1))
      : Math.min(takeLength, Math.max(to, c.in + 1));
  return { ...cut, [id]: { ...c, [edge]: Math.round(at * 100) / 100 } };
}
