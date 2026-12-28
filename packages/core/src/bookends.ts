import { z } from 'zod';
import type { Bookend, Cut } from './edl';
import type { Sample } from './telemetry';

/**
 * The opening and the end screen of a film (ADR 0025): several shots, then the route on a map; and a page with a
 * few last shots in a frame. The skill's `bookends.mjs` makes both. They are in the cut as `screen`, beside one plain
 * shot that stands in for them wherever the script is not there.
 */

/** A take's or segment's name: part of file names, so never a path. */
export const SEGMENT = /^[A-Za-z0-9][\w.-]{0,100}$/;
const seconds = z.number().min(0).max(1_000_000);
export const shotRangeSchema = z
  .object({ seg: z.string().regex(SEGMENT), in: seconds, out: seconds })
  .strip();
export type ShotRange = z.infer<typeof shotRangeSchema>;
const placeSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  code: z.string().max(12).default(''),
  sub: z.string().max(80).default(''),
});
export const routeSchema = z.object({ from: placeSchema, to: placeSchema });
export type Route = z.infer<typeof routeSchema>;
export const MOST_SHOTS = 6;
const shots = z.array(shotRangeSchema).min(1).max(MOST_SHOTS);
export const openerSchema = routeSchema.extend({ shots });
export const endingSchema = z.object({ shots });
export type Opener = z.infer<typeof openerSchema>;
export type Ending = z.infer<typeof endingSchema>;

type Loose = Readonly<Record<string, unknown>>;
export const openerOf = (cut: Pick<Cut, 'intro'>): Opener | null =>
  openerSchema.safeParse(cut.intro['screen']).data ?? null;
export const endingOf = (cut: Pick<Cut, 'outro'>): Ending | null =>
  endingSchema.safeParse(cut.outro['screen']).data ?? null;
export const shotsOf = (cut: Pick<Cut, 'intro' | 'outro'>, end: 'intro' | 'outro'): ShotRange[] =>
  (end === 'intro' ? openerOf(cut) : endingOf(cut))?.shots ?? [];
/** Whether an opening or an ending is made of several shots and a page. */
export const hasScreen = (c: Loose, end: 'intro' | 'outro'): boolean =>
  (end === 'intro' ? openerSchema : endingSchema).safeParse(c['screen']).success;

/** The timing of `bookends.mjs`: its dissolves, and how long the title page is shown. When it changes, change it too. */
export const SHOT_JOIN = 0.5;
export const TITLE_SECONDS = 8.3;
/** The least a shot lasts: longer than its two dissolves. */
export const LEAST_SHOT = 1.2;

/** A stretch of an opening or an end screen, in its own seconds. `seg` is empty on the title page. */
export interface Piece extends ShotRange {
  readonly from: number;
  readonly to: number;
}
const TITLE = '';
/** What is on, one after the other. Neighbours meet in the middle of the dissolve they share. */
function piecesOf(list: readonly ShotRange[], title: boolean): Piece[] {
  let at = 0;
  const out = list.map((s, i): Piece => {
    const length = s.out - s.in;
    const a = i ? SHOT_JOIN / 2 : 0;
    const b = length - (i < list.length - 1 || title ? SHOT_JOIN / 2 : 0);
    const piece = { seg: s.seg, from: at + a, to: at + b, in: s.in + a, out: s.in + b };
    at += length - SHOT_JOIN;
    return piece;
  });
  if (title)
    out.push({
      ...{ seg: TITLE, from: at + SHOT_JOIN / 2, to: at + TITLE_SECONDS },
      ...{ in: SHOT_JOIN / 2, out: TITLE_SECONDS },
    });
  return out;
}
export const screenPieces = (cut: Cut, end: 'intro' | 'outro'): Piece[] => {
  const list = shotsOf(cut, end);
  return list.length ? piecesOf(list, end === 'intro') : [];
};
/** How long it lasts, as the script says it: whole hundredths, never more than there is. */
export const screenSeconds = (cut: Cut, end: 'intro' | 'outro'): number =>
  Math.floor((screenPieces(cut, end).at(-1)?.to ?? 0) * 100 + 1e-6) / 100;

/** The segments the two are rendered from. No take can have such a name. */
export const MADE = { intro: '_opener', outro: '_outro' } as const;
/**
 * The cut with both as the finished segments they become. `made` says how long each really is; what is not there
 * lasts as long as it should.
 */
export function asFilmed(cut: Cut, made: { intro?: number; outro?: number } = {}): Cut {
  const end = (key: 'intro' | 'outro'): Bookend => {
    if (!shotsOf(cut, key).length) return cut[key];
    const out = Math.min(screenSeconds(cut, key), made[key] ?? Infinity);
    return { seg: MADE[key], in: 0, out, title: cut[key].title, recap: false, drawn: true };
  };
  return { ...cut, intro: end('intro'), outro: end('outro') };
}

/** The two lines of the title page: "Madeira – Tenerife" reads "MADEIRA TO" and, in colour, "TENERIFE". */
export function titleLines(title: string): [string, string] {
  const words = title.trim().toUpperCase().replaceAll('→', ' → ').split(/\s+/);
  const text = words.join(' ');
  const way = words.findIndex(
    (w, i) => i > 0 && i < words.length - 1 && ['–', '—', '-', '→', 'TO'].includes(w),
  );
  if (way > 0) return [`${words.slice(0, way).join(' ')} TO`, words.slice(way + 1).join(' ')];
  if (words.length < 2) return [text, ''];
  // The break that makes the two lines most alike.
  const longest = (i: number) =>
    Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length);
  let at = 1;
  for (let i = 2; i < words.length; i++) if (longest(i) < longest(at)) at = i;
  return [words.slice(0, at).join(' '), words.slice(at).join(' ')];
}

/** Closer than this, there is no route to draw. The script refuses 0.05 degrees. */
const APART = 0.1;
/**
 * Where a flight took off from and landed, as recorded. Null when a part of it is missing, or it came back to where
 * it began: then there is nothing to draw on a map.
 */
export function flownBetween(
  samples: readonly Sample[],
): { from: { lat: number; lon: number }; to: { lat: number; lon: number } } | null {
  const up = samples.findIndex((s) => !s.onGround);
  const down = samples.findLastIndex((s) => !s.onGround);
  const [a, b] = [samples[up - 1], samples[down + 1]];
  if (!a || !b) return null;
  const east = ((((b.lon - a.lon + 180) % 360) + 360) % 360) - 180;
  const far = Math.hypot(east * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat);
  return far < APART ? null : { from: { lat: a.lat, lon: a.lon }, to: { lat: b.lat, lon: b.lon } };
}

/** What is wrong with shots Claude chose, beyond what the rules of every cut say. */
export function shotTrouble(
  list: readonly ShotRange[],
  camera: Readonly<Record<string, readonly number[]>>,
  what: string,
): string[] {
  return list.flatMap((s, i) => {
    const at = (camera[s.seg] ?? []).find((t) => t > s.in + 0.05 && t < s.out - 0.05);
    return at === undefined
      ? []
      : [
          `${what}, shot ${i + 1} (${s.seg} ${s.in}-${s.out}): the camera changes at ${at.toFixed(1)}. Keep it within one camera.`,
        ];
  });
}
