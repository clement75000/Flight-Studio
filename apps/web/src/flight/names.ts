import type { Cut, FlightView } from '@flight-studio/core';

const words = (x: unknown): string => (typeof x === 'string' ? x : '');
interface Named {
  readonly [key: string]: unknown;
  readonly seg: string;
  readonly in: number;
  readonly out: number;
}
/** What to call a clip: its title, else the shot or moment it shows, else its phase, else its number. */
export function clipName(v: FlightView, c: Named, number?: number): string {
  const inside = v.moments.filter(
    (m) =>
      m.seg === c.seg &&
      m.kind !== 'problem' &&
      m.kind !== 'app' &&
      m.t0 < c.out - 0.5 &&
      m.t1 > c.in + 0.5,
  );
  const shown = inside.find((m) => m.must) ?? inside.find((m) => m.kind === 'camera') ?? inside[0];
  return (
    words(c['title']) ||
    (shown?.title ?? '') ||
    words(c['phase']) ||
    (number ? `Clip ${number}` : 'Clip')
  );
}
/** The same for a place in the cut, with its opening and its ending. */
export function nameIn(v: FlightView, cut: Cut, id: string): string {
  if (id === 'intro') return 'Opening';
  if (id === 'outro') return 'Ending';
  const i = cut.clips.findIndex((c) => c.id === id);
  const c = cut.clips[i];
  return c ? clipName(v, c, i + 1) : 'Clip';
}
