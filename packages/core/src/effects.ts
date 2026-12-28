import { z } from 'zod';
import type { Placed } from './film';
import { termsSchema, type Terms } from './sound';

/** Sound effects: what a film could use, and the user's own files that play in it (ADR 0015). */

/**
 * `once`: in front, one time at each of its places. `background`: low, and repeated to the end of the clip at each
 * place. `film`: low, under everything, wherever its places are.
 */
export const ROLES = ['once', 'background', 'film'] as const;
export const MAX_PLACES = 12;
const spot = {
  /** The clip it belongs to, or `intro` or `outro`: it moves with it. */
  clip: z.string().max(60),
  after: z.number().min(0).max(600),
};
const wanted = {
  name: z.string().trim().min(1).max(80),
  role: z.enum(ROLES),
  /** What it does for the film. */
  why: z.string().max(400),
  search: z.array(z.string().trim().min(1).max(60)).max(3),
};
/** What Claude answers. */
export const effectIdeasSchema = z.object({
  say: z.string(),
  effects: z
    .array(z.object({ ...wanted, places: z.array(z.object(spot)).min(1).max(MAX_PLACES) }))
    .max(6),
});
export type EffectIdea = z.infer<typeof effectIdeasSchema>['effects'][number];
/** One time it plays, and the piece of the file that is heard then. */
export const effectPlaceSchema = z.object({
  ...spot,
  /** Seconds into the file: one file often holds several takes. */
  from: z.number().min(0).max(3600),
  /** Null: to the end of the sound, or of the clip when it plays in the background. */
  seconds: z.number().min(0.1).max(600).nullable(),
});
export type EffectPlace = z.infer<typeof effectPlaceSchema>;
/** An effect had one place, written beside its name, before it could have several. */
const withPlaces = (e: unknown): unknown => {
  if (typeof e !== 'object' || e === null || 'places' in e || !('clip' in e)) return e;
  const { clip, after, from, seconds, ...rest } = e as Record<string, unknown>;
  return { ...rest, places: [{ clip, after, from, seconds }] };
};
export const effectSchema = z.preprocess(
  withPlaces,
  z.object({
    id: z.string().regex(/^e\d{1,4}$/),
    ...wanted,
    places: z.array(effectPlaceSchema).min(1).max(MAX_PLACES),
    /** A name in `music/effects/`. Null: it is only an idea, and not in the film. */
    file: z.string().max(300).nullable(),
    /** In dB, beside the level the mix gives it. */
    gain: z.number().min(-12).max(12),
  }),
);
export type Effect = z.infer<typeof effectSchema>;
/** In studio/effects.json. */
export const effectsSchema = z.object({
  list: z.array(effectSchema).max(30).default([]),
  /** Whose the files are, by name. */
  terms: z.record(z.string(), termsSchema).default({}),
  /** Files that are not in the film, by name, and why: Claude found no place for them, or the user took them out. */
  left: z.record(z.string(), z.string().max(400)).default({}),
});
export type Effects = z.infer<typeof effectsSchema>;

/** Where Claude lays the user's files. It can't hear them: what is measured of each is in the request. */
export const placingSchema = z.object({
  say: z.string(),
  sounds: z.array(
    z.object({
      file: z.string(),
      /** The idea it answers, by its id. */
      idea: z.string().nullable(),
      name: wanted.name,
      why: wanted.why,
      role: wanted.role,
      /** None: it fits nowhere, and `why` says so. */
      places: z.array(effectPlaceSchema).max(MAX_PLACES),
      gain: z.number().min(-12).max(12),
    }),
  ),
});
export type Placing = z.infer<typeof placingSchema>['sounds'][number];
/** What is known of a file without listening: its length, and the stretches in which something is heard. */
export interface Heard {
  readonly seconds: number;
  readonly heard: readonly (readonly [number, number])[];
}

export interface EffectFile {
  readonly name: string;
  /** What to listen to, inside the flight's folder. */
  readonly file: string;
  readonly at: number;
}
/**
 * `playing`: in the film. `some`: at some of its places only. `idea`: it has no file. `terms`: the user has not said
 * whose the file is. `gone`: its file is not there any more. `clip`: nowhere, as each clip is not in the cut, or ends
 * before it begins.
 */
export type EffectState = 'playing' | 'some' | 'idea' | 'terms' | 'gone' | 'clip';
export interface EffectsView {
  readonly effects: Effects;
  readonly files: readonly EffectFile[];
  readonly states: Readonly<Record<string, EffectState>>;
  readonly missing: string;
}

/** New ideas take the place of the old ones. What has a file is the user's, and stays. */
export function withIdeas(list: readonly Effect[], ideas: readonly EffectIdea[]): Effect[] {
  const kept = list.filter((e) => e.file !== null);
  const last = Math.max(0, ...list.map((e) => Number(e.id.slice(1))));
  return [
    ...kept,
    ...ideas.map((idea, i) => ({
      id: `e${last + i + 1}`,
      ...idea,
      places: idea.places.map((p) => ({ ...p, from: 0, seconds: null })),
      ...{ file: null, gain: 0 },
    })),
  ].slice(0, 30);
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** A background that repeats less than this is heard as a loop. */
const LOOP = 4;
/**
 * Claude's places as the mix can play them: only in clips that are there, never from a silence or past the end of the
 * file, and an accent ends with the piece of the file it began in. Empty when nothing is left.
 */
export function playable(
  { role, places }: Pick<Placing, 'role' | 'places'>,
  film: readonly Placed[],
  { seconds, heard }: Heard,
): EffectPlace[] {
  const first = heard[0];
  if (!first) return [];
  const all = role === 'film' ? [{ ...places[0], clip: 'intro', after: 0, seconds: null }] : places;
  return all.flatMap((p): EffectPlace[] => {
    const clip = onClip(p, film);
    if (!clip) return [];
    const wanted = p.from ?? 0;
    const piece = heard.find(([, to]) => to > wanted + 0.1) ?? first;
    let from = piece === first && wanted > first[1] ? first[0] : Math.max(wanted, piece[0]);
    if (role !== 'once') {
      if (seconds - from < LOOP) from = first[0];
      const room = clip.to - clip.from - p.after;
      const lasts = p.seconds !== null && p.seconds < room ? p.seconds : null;
      return [{ clip: p.clip, after: p.after, from: r2(from), seconds: lasts }];
    }
    const lasts = Math.min(p.seconds ?? piece[1] - from, seconds - from, 600);
    return [{ clip: p.clip, after: p.after, from: r2(from), seconds: Math.max(0.1, r2(lasts)) }];
  });
}
/** Takes in what Claude said of some files. An idea that a file answers is not looked for any more. */
export function withPlaced(
  now: Effects,
  asked: readonly string[],
  sounds: readonly Placing[],
  film: readonly Placed[],
  heard: ReadonlyMap<string, Heard>,
): Effects {
  // Removed, or taken out, while Claude was thinking: that stays so.
  const wanted = asked.filter((f) => Object.hasOwn(now.terms, f) && !Object.hasOwn(now.left, f));
  const left = { ...now.left };
  const answered = new Set<string>();
  const added: Omit<Effect, 'id'>[] = [];
  for (const file of wanted) {
    const s = sounds.find((x) => x.file === file);
    const h = heard.get(file);
    const places = s && h ? playable(s, film, h) : [];
    if (!s || !places.length) {
      left[file] = !h?.heard.length
        ? 'Nothing is heard in this file.'
        : (!s?.places.length && s?.why) || 'Claude found no place for it in this film.';
      continue;
    }
    const idea = now.list.find((e) => e.id === s.idea && e.file === null);
    if (idea) answered.add(idea.id);
    const { name, why, role, gain } = s;
    added.push({ name, why, role, gain, places, file, search: idea?.search ?? [] });
  }
  const last = Math.max(0, ...now.list.map((e) => Number(e.id.slice(1))));
  const kept = now.list.filter(
    (e) => !answered.has(e.id) && !(e.file !== null && wanted.includes(e.file)),
  );
  // The user's sounds first: there is room for 30, and ideas can be had again.
  const list = [...kept, ...added.map((e, i) => ({ id: `e${last + i + 1}`, ...e }))]
    .sort((a, b) => Number(a.file === null) - Number(b.file === null))
    .slice(0, 30);
  return { ...now, list, left };
}

export const effectState = (
  e: Effect,
  film: readonly Placed[],
  names: ReadonlySet<string>,
  terms: Readonly<Record<string, Terms>>,
): EffectState => {
  if (e.file === null) return 'idea';
  if (!names.has(e.file)) return 'gone';
  if (!Object.hasOwn(terms, e.file)) return 'terms';
  if (!playsAt(e, film).length) return 'clip';
  return e.role === 'film' || e.places.every((p) => onClip(p, film)) ? 'playing' : 'some';
};
const onClip = (p: Pick<EffectPlace, 'clip' | 'after'>, film: readonly Placed[]) =>
  film.find((c) => c.id === p.clip && c.from + p.after < c.to - 0.05);

export interface Playing {
  /** On the film. */
  readonly at: number;
  /** Into the file. */
  readonly from: number;
  /** Null is to the end of its file. */
  readonly seconds: number | null;
}
/**
 * Every time it plays on the film, in order. In the background it goes on over clips that follow each other, as a
 * sound that fades out and in again at a cut is heard as a hole.
 */
export function playsAt(e: Pick<Effect, 'places' | 'role'>, film: readonly Placed[]): Playing[] {
  if (e.role === 'film') {
    const end = film.at(-1)?.to ?? 0;
    return end > 0 ? [{ at: 0, from: e.places[0]?.from ?? 0, seconds: end }] : [];
  }
  const all = e.places
    .flatMap((p): Playing[] => {
      const clip = onClip(p, film);
      if (!clip) return [];
      const at = clip.from + p.after;
      const seconds = p.seconds ?? (e.role === 'background' ? clip.to - at : null);
      return [{ at, from: p.from, seconds }];
    })
    .sort((a, b) => a.at - b.at);
  if (e.role === 'once') return all;
  const out: Playing[] = [];
  for (const p of all) {
    const last = out.at(-1);
    const end = last ? last.at + (last.seconds ?? 0) : 0;
    if (last && last.from === p.from && p.at - end < 0.1)
      out[out.length - 1] = {
        ...last,
        seconds: Math.max(end, p.at + (p.seconds ?? 0)) - last.at,
      };
    else out.push(p);
  }
  return out;
}
