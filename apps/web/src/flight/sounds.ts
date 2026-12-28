import {
  cameraOf,
  layout,
  playsAt,
  type Effect,
  type EffectState,
  type EffectsView,
  type Effects,
  type FlightView,
  type Placed,
} from '@flight-studio/core';
import { clock } from '../shared/format';
import { nameIn } from './names';

type File = EffectsView['files'][number];

/** The sounds, by what they ask of the user. */
export interface Sorted {
  /** Files nobody said the origin of yet. */
  readonly asking: readonly File[];
  /** Heard in the film, if not at each of their places. */
  readonly heard: readonly Effect[];
  /** They were placed, and are not heard: something about them has changed. */
  readonly silent: readonly Effect[];
  /** Files without a place. */
  readonly loose: readonly File[];
  /** No file yet. */
  readonly ideas: readonly Effect[];
}
export function sorted(
  { list, terms }: Effects,
  { files, states }: Pick<EffectsView, 'files' | 'states'>,
): Sorted {
  const used = list.filter((e) => e.file !== null);
  const free = files.filter((f) => !used.some((e) => e.file === f.name));
  const isHeard = (e: Effect) => {
    const state: EffectState | undefined = states[e.id];
    return state === 'playing' || state === 'some';
  };
  return {
    asking: free.filter((f) => !Object.hasOwn(terms, f.name)),
    heard: used.filter(isHeard),
    silent: used.filter((e) => !isHeard(e)),
    loose: free.filter((f) => Object.hasOwn(terms, f.name)),
    ideas: list.filter((e) => e.file === null),
  };
}

export const filmOf = (v: Pick<FlightView, 'cut' | 'takes'>): Placed[] =>
  v.cut ? layout(v.cut, cameraOf(v.takes)) : [];

const span = (from: number, to: number) =>
  clock(from) === clock(to) ? clock(from) : `${clock(from)}–${clock(to)}`;

/** Where and when a sound is heard, in words. Empty when it is heard nowhere. */
export function where(v: FlightView, e: Effect, film: readonly Placed[]): string {
  const { cut } = v;
  const plays = playsAt(e, film);
  if (!cut || !plays.length) return '';
  if (e.role === 'film') return 'Quietly, under the whole film';
  if (e.role === 'background') {
    const there = e.places.filter((p) => film.some((c) => c.id === p.clip));
    const on = [...new Set(there.map((p) => nameIn(v, cut, p.clip)))].join(', ');
    const at = plays.map((p) => span(p.at, p.at + (p.seconds ?? 0))).join(', ');
    return `Quietly, under: ${on} (${at})`;
  }
  const at = plays.map((p) => {
    const clip = film.find((c) => p.at >= c.from && p.at < c.to);
    return clip ? `${clock(p.at)} in ${nameIn(v, cut, clip.id)}` : clock(p.at);
  });
  return `${at.length === 1 ? 'Once' : `${at.length} times`}: ${at.join(', ')}`;
}

/** How long the drawing of a film is, in its own units. */
export const LANE = 1000;
/** Less than this can't be seen. */
const LEAST = 6;
/** The film as a line: where its clips meet, and the stretches in which a sound is heard. */
export function lane(e: Pick<Effect, 'places' | 'role'>, film: readonly Placed[]) {
  const end = film.at(-1)?.to ?? 0;
  if (end <= 0) return { joins: [], plays: [] };
  const x = (t: number) => Math.round((t / end) * LANE);
  return {
    joins: film.slice(0, -1).map((c) => x(c.to)),
    plays: playsAt(e, film).map((p) => {
      const from = Math.min(x(p.at), LANE - LEAST);
      const wide = x(p.at + (p.seconds ?? 0)) - from;
      return { x: from, width: Math.min(Math.max(LEAST, wide), LANE - from) };
    }),
  };
}
