import { z } from 'zod';
import type { Cut, Clip } from './edl';
import {
  effectPlaceSchema,
  effectSchema,
  MAX_PLACES,
  playable,
  ROLES,
  type Effect,
  type Effects,
  type Heard,
} from './effects';
import type { Placed } from './film';
import { calledIn } from './proposal-names';

/** Changes to the sounds in the film that Claude proposes in a conversation. None is made until it is accepted. */

const gain = z.number().min(-12).max(12);
/** What Claude may answer: a sound by its id, and all of its places when one of them changes. */
export const soundOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('change'),
    sound: z.string(),
    set: z.object({
      role: z.enum(ROLES).optional(),
      places: z.array(effectPlaceSchema).min(1).max(MAX_PLACES).optional(),
      gain: gain.optional(),
    }),
    why: z.string(),
  }),
  z.object({ op: z.literal('leave out'), sound: z.string(), why: z.string() }),
]);
export type SoundOp = z.infer<typeof soundOpSchema>;

/** The same as it waits for the user: the sound as it was, and as it can be played. Null: out of the film. */
export const soundChangeSchema = z.object({
  was: effectSchema,
  to: effectSchema.nullable(),
  why: z.string(),
});
export type SoundChange = z.infer<typeof soundChangeSchema>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Null when it changes nothing, or when nothing of it could be played. `heard` is needed for other places only. */
export function soundChange(
  was: Effect,
  op: SoundOp,
  film: readonly Placed[],
  heard: Heard | undefined,
): SoundChange | null {
  if (op.op === 'leave out') return { was, to: null, why: op.why };
  const role = op.set.role ?? was.role;
  let { places } = was;
  if (role !== was.role || op.set.places) {
    places = heard ? playable({ role, places: op.set.places ?? places }, film, heard) : [];
    if (!places.length) return null;
  }
  const to = { ...was, role, places, gain: op.set.gain ?? was.gain };
  return same([to.role, to.places, to.gain], [was.role, was.places, was.gain])
    ? null
    : { was, to, why: op.why };
}

const playedBy = (list: readonly Effect[], { was }: SoundChange) =>
  list.find((e) => e.id === was.id && e.file === was.file);
/** Whether the sound is still there to change: it may have been placed again, or left out, since. */
export const stillThere = (now: Effects, change: SoundChange): boolean =>
  playedBy(now.list, change) !== undefined;
/** The sounds with the chosen changes. Only what a change is about: the rest stays as the user has it now. */
export function withSoundChanges(now: Effects, changes: readonly SoundChange[]): Effects {
  return changes.reduce((all, change) => {
    const { was, to } = change;
    const e = playedBy(all.list, change);
    if (!e) return all;
    if (!to)
      return {
        ...all,
        list: all.list.filter((x) => x !== e),
        left: e.file === null ? all.left : { ...all.left, [e.file]: 'You left it out.' },
      };
    const moved = !same([was.role, was.places], [to.role, to.places]);
    const next = {
      ...e,
      ...(moved ? { role: to.role, places: to.places } : {}),
      ...(was.gain === to.gain ? {} : { gain: to.gain }),
    };
    return { ...all, list: all.list.map((x) => (x === e ? next : x)) };
  }, now);
}

const secs = (n: number) => `${Math.round(n * 10) / 10} s`;
/** One change in plain words. `called` names a clip without a title. */
export function describeSound(
  cut: Cut,
  { was, to }: SoundChange,
  called?: (clip: Clip) => string,
): string {
  if (!to) return `Leave out the sound “${was.name}”`;
  const parts: string[] = [];
  if (!same([was.role, was.places], [to.role, to.places])) {
    const on = to.places.map((p) => {
      const lasts = p.seconds === null ? '' : `${secs(p.seconds)} `;
      return `${lasts}in ${calledIn(cut, p.clip, called)}${p.after ? `, ${secs(p.after)} into it` : ''}`;
    });
    const more = on.length - 3;
    parts.push(
      to.role === 'film'
        ? 'play quietly under the whole film'
        : `play ${to.role === 'background' ? 'quietly ' : ''}${on.slice(0, 3).join('; ')}${more > 0 ? `; and ${more} more` : ''}`,
    );
  }
  const louder = to.gain - was.gain;
  if (louder) parts.push(louder > 0 ? 'louder' : 'softer');
  return `Sound “${was.name}”: ${parts.join(', ')}`;
}
