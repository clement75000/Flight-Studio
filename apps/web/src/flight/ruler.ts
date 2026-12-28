import {
  shotsOf,
  trim,
  type Bookend,
  type Clip,
  type Cut,
  type FlightView,
  type Placed,
} from '@flight-studio/core';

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

/** The takes one after another: where each starts, how long they are together, and which one is at a place. */
export function placesOf(v: Pick<FlightView, 'takes'>) {
  const starts = new Map<string, number>();
  let total = 0;
  for (const t of v.takes) {
    starts.set(t.seg, total);
    total += t.seconds;
  }
  const start = (seg: string) => starts.get(seg) ?? 0;
  const takeAt = (at: number) => v.takes.findLast((t) => start(t.seg) <= at) ?? v.takes[0];
  return { start, total, takeAt };
}
/** The stretches of the whole flight that the film leaves out. */
export function unused(cut: Cut, v: Pick<FlightView, 'takes'>): [number, number][] {
  const { start, total } = placesOf(v);
  const ends = (['intro', 'outro'] as const).flatMap((k) => {
    const shots = shotsOf(cut, k);
    return shots.length ? shots : [cut[k]];
  });
  const used = [...ends, ...cut.clips]
    .filter((c) => v.takes.some((t) => t.seg === c.seg))
    .map((c) => [start(c.seg) + c.in, start(c.seg) + c.out] as const)
    .sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let at = 0;
  for (const [from, to] of used) {
    if (from > at) gaps.push([at, from]);
    at = Math.max(at, to);
  }
  if (at < total) gaps.push([at, total]);
  return gaps;
}
/** The names that fit beside each other, from the left. */
export function withSpace(all: readonly { readonly x: number; readonly text: string }[]) {
  let free = 0;
  return all.filter(({ x, text }) => {
    if (x < free) return false;
    free = x + text.length * 7.5 + 16;
    return true;
  });
}
