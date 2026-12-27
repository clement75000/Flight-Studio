import { useMemo } from 'react';
import type { FlightView } from '@flight-studio/core';

/** The part of the timeline under the ground line: the picture of a clip on the ground, and a finger high. */
export const BASE = 0.4;

export interface Heights {
  /** From 0, the lowest of the flight, to 1. */
  readonly at: (seg: string, t: number) => number;
  /** The heights over a stretch, evenly spaced from its start to its end. */
  readonly over: (seg: string, from: number, to: number, count?: number) => number[];
}

/** How high the aircraft was at any moment of the footage. Footage without data lies on the ground. */
export function heightsOf(points: FlightView['profile']): Heights {
  const all = points.map((p) => p.alt);
  const low = Math.min(...all);
  const span = Math.max(300, Math.max(...all) - low); // a taxi test is no mountain
  const takes = new Map<string, FlightView['profile'][number][]>();
  for (const p of points) takes.set(p.seg, [...(takes.get(p.seg) ?? []), p]);
  const at = (seg: string, t: number) => {
    const line = takes.get(seg);
    if (!line?.length) return 0;
    const i = line.findIndex((p) => p.t >= t);
    const b = line[i] ?? line.at(-1)!;
    const a = line[i - 1] ?? b;
    const alt = i < 0 || a === b ? b.alt : a.alt + ((b.alt - a.alt) * (t - a.t)) / (b.t - a.t);
    return (alt - low) / span;
  };
  return {
    at,
    over: (seg, from, to, count = 2) =>
      Array.from({ length: count }, (_, i) => at(seg, from + ((to - from) * i) / (count - 1))),
  };
}
export const useHeights = (v: FlightView): Heights =>
  useMemo(() => heightsOf(v.profile), [v.profile]);
