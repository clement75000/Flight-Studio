import { z } from 'zod';
import type { Placed } from './film';
import { termsSchema, type Terms } from './sound';

/** Sound effects: what a film could use, and the user's own files that play in it (ADR 0015). */

export const ROLES = ['once', 'background'] as const;
const wanted = {
  name: z.string().trim().min(1).max(80),
  /** Played once, or low and repeated for as long as it lasts. */
  role: z.enum(ROLES),
  /** The clip it belongs to, or `intro` or `outro`: it moves with it. */
  clip: z.string().max(60),
  after: z.number().min(0).max(600),
  /** What it does for the film. */
  why: z.string().max(400),
  search: z.array(z.string().trim().min(1).max(60)).max(3),
};
/** What Claude answers. */
export const effectIdeasSchema = z.object({
  say: z.string(),
  effects: z.array(z.object(wanted)).max(6),
});
export type EffectIdea = z.infer<typeof effectIdeasSchema>['effects'][number];
export const effectSchema = z.object({
  id: z.string().regex(/^e\d{1,4}$/),
  ...wanted,
  /** A name in `music/effects/`. Null: it is only an idea, and not in the film. */
  file: z.string().max(300).nullable(),
  /** Seconds into the file: one file often holds several takes. */
  from: z.number().min(0).max(3600),
  /** Null: to the end of the sound, or of the clip when it plays in the background. */
  seconds: z.number().min(0.1).max(600).nullable(),
  /** In dB, beside the level the mix gives it. */
  gain: z.number().min(-12).max(12),
});
export type Effect = z.infer<typeof effectSchema>;
/** In studio/effects.json. */
export const effectsSchema = z.object({
  list: z.array(effectSchema).max(30).default([]),
  /** Whose the files are, by name. */
  terms: z.record(z.string(), termsSchema).default({}),
});
export type Effects = z.infer<typeof effectsSchema>;

export interface EffectFile {
  readonly name: string;
  /** What to listen to, inside the flight's folder. */
  readonly file: string;
  readonly at: number;
}
/**
 * `playing`: in the film. `idea`: it has no file. `terms`: the user has not said whose the file is.
 * `gone`: its file is not there any more. `clip`: its clip is not in the cut, or ends before it begins.
 */
export type EffectState = 'playing' | 'idea' | 'terms' | 'gone' | 'clip';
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
      ...{ file: null, from: 0, seconds: null, gain: 0 },
    })),
  ].slice(0, 30);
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
  return playsAt(e, film) ? 'playing' : 'clip';
};
/** Where it plays on the film; `seconds` null is to the end of its file. */
export function playsAt(
  e: Pick<Effect, 'clip' | 'after' | 'role' | 'seconds'>,
  film: readonly Placed[],
): { at: number; seconds: number | null } | null {
  const clip = film.find((p) => p.id === e.clip);
  if (!clip || clip.from + e.after >= clip.to - 0.05) return null;
  const at = clip.from + e.after;
  return { at, seconds: e.seconds ?? (e.role === 'background' ? clip.to - at : null) };
}
