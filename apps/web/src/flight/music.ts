import type { FlightView, Sound, Terms, Track } from '@flight-studio/core';
import { clock } from '../shared/format';

export const LICENCE: readonly { id: Terms['licence']; name: string; text: string }[] = [
  { id: 'own', name: 'I made it', text: 'Or it was made for me. No credit is needed.' },
  { id: 'standard', name: 'I have a licence', text: 'Bought, or from a service I subscribe to.' },
  { id: 'cc-by', name: 'Free, with a credit', text: 'Such as CC BY, or a site that asks for one.' },
  { id: 'cc0', name: 'Free, no credit', text: 'CC0 or public domain.' },
];
export const LEVEL: readonly { id: Sound['level']; name: string; text: string }[] = [
  { id: 'under', name: 'Under the flight', text: 'Engines and voices stay in front.' },
  { id: 'lead', name: 'In front', text: 'The music leads, and steps back where somebody speaks.' },
];

/** What to know about the music of a film that is up to date: that it ends before the film does. */
export function tooShort(film: FlightView['films'][number] | undefined): string {
  return film?.current && film.musicEnds !== null
    ? `The music ends at ${clock(film.musicEnds)}, before the film does: no part of it could be repeated. Choose a longer piece to have music to the end.`
    : '';
}

/** Where a track is from, and what that means for the video, in one line. */
export function fromWhere(t: Track): string {
  const own = LICENCE.find((l) => l.id === t.licence)?.name;
  const what =
    t.kind === 'composed'
      ? ['Composed on this PC', t.by]
      : t.kind === 'found'
        ? [t.by, t.licence === 'by' ? 'free, its credit goes into the description' : 'free to use']
        : ['Your file', own ?? 'not said where it is from'];
  return what.filter(Boolean).join(' · ');
}
