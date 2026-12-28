import { z } from 'zod';
import { checkCut, clipSchema, edlSchema, type Cut, type Problem } from './edl';
import { cameraOf, filmSeconds } from './film';
import type { FlightView } from './api';
import type { Tune } from './sound';

/** The short film of a flight: a cut of its own beside the film's (ADR 0017). */

/** What people watch to the end where it is posted, in seconds. */
export const HIGHLIGHT = { least: 45, most: 120 } as const;

const cutSchema = edlSchema.extend({ clips: z.array(clipSchema.extend({ id: z.string() })) });
export const highlightSchema = z.object({
  /** What it tells, in Claude's words. */
  story: z.string().max(2000),
  /** The music of the film, when it has any. */
  music: z.boolean(),
  cut: cutSchema,
});
export interface Highlight {
  readonly story: string;
  readonly music: boolean;
  readonly cut: Cut;
}

/** What stands in its way. The shots the user set up for the film need not be whole here. */
export const highlightProblems = (cut: Cut, v: FlightView): Problem[] =>
  checkCut(cut, Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds])), []);
/** What only makes it weaker; empty when it is as long as it should be. */
export function highlightLength(cut: Cut, v: FlightView): string {
  const s = Math.round(filmSeconds(cut, cameraOf(v.takes)));
  if (s > HIGHLIGHT.most)
    return `It lasts ${s} seconds. Most people leave before that: ${HIGHLIGHT.most} is enough.`;
  if (s < HIGHLIGHT.least) return `It lasts only ${s} seconds. A Short may suit so little better.`;
  return '';
}

export interface HighlightView {
  readonly highlight: Highlight | null;
  readonly problems: readonly Problem[];
  /** Pictures of its title page and its end screen, as a flight has those of its film. */
  readonly screens: FlightView['screens'];
  /** The finished video, inside the flight's folder. */
  readonly file: string | null;
  readonly at: number;
  readonly bytes: number;
  readonly current: boolean;
  /** The credit its music asks for. */
  readonly credit: string;
  /** The film has music that it can use. */
  readonly music: boolean;
  /** What its preview plays of that music; null when there is none, or nobody has measured it yet. */
  readonly tune: Tune | null;
}
