import { z } from 'zod';
import { shotsOf, type ShotRange } from './bookends';
import type { Cut } from './edl';
import type { Placed } from './film';
import { isDrawn } from './foreign';

/** Vertical Shorts: a story of its own from the footage, with the aircraft whole in the frame (ADR 0016). */

/** The aircraft in the picture over a whole clip: left, top, right and bottom, in pixels of 1920 × 1080. */
export const boxSchema = z.object({
  left: z.number().min(0).max(1920),
  top: z.number().min(0).max(1080),
  right: z.number().min(0).max(1920),
  bottom: z.number().min(0).max(1080),
});
export type Box = z.infer<typeof boxSchema>;
/** Nothing is cut off: what a clip shows until somebody has looked where the aircraft is. */
export const WHOLE: Box = { left: 0, top: 0, right: 1920, bottom: 1080 };

const words = z.string().trim().max(200);
const shot = {
  seg: z.string().min(1),
  in: z.number().min(0),
  out: z.number().min(0),
  /** `full`: the game fills the screen. `split`: the game above, the pilot's app below. */
  layout: z.enum(['full', 'split']),
  /** The picture is from inside the cockpit. */
  inside: z.boolean(),
  /** On `full`: large, and `sub` under it. Without a title, and on `split`, `sub` is the small line above `text`. */
  title: words,
  sub: words,
  text: words,
};
export const shortShotSchema = z.object(shot);
const post = {
  name: z.string().trim().min(1).max(100),
  /** To paste under the video. */
  caption: z.string().trim().max(2000),
  tags: z.array(z.string().trim().max(60)).max(15),
};
export const shortPostSchema = z.object(post);
/** How many shots a Short may have: a file with more is not read. */
export const MOST_SHORT_SHOTS = 20;
/** What Claude answers. */
export const shortIdeasSchema = z.object({
  say: z.string(),
  shorts: z
    .array(z.object({ ...post, why: z.string(), clips: z.array(z.object(shot)).min(2).max(15) }))
    .min(1)
    .max(3),
});
export const shortSchema = z.object({
  id: z.string().regex(/^\d{1,4}$/),
  ...post,
  why: z.string().max(1000),
  /** The music of the film, when it has any. */
  music: z.boolean(),
  /** The product's logo on the first shot, and an end screen. Shorts from before there was one have none. */
  branding: z.boolean().default(false),
  clips: z
    .array(
      z.object({
        /** Names the shot in a proposal. Files from before there were any have none: see `withShotIds`. */
        id: z.string().default(''),
        ...shot,
        box: boxSchema.nullable(),
      }),
    )
    .max(MOST_SHORT_SHOTS),
});
export type Short = z.infer<typeof shortSchema>;
export type ShortClip = Short['clips'][number];
/** In studio/shorts.json. */
export const shortsSchema = z.object({ list: z.array(shortSchema).max(30).default([]) });
export type Shorts = z.infer<typeof shortsSchema>;
/** Gives every shot a stable id, as the clips of a cut have. */
export function withShotIds(s: Short): Short {
  const used = new Set<string>();
  let n = s.clips.length;
  const clips = s.clips.map((c, i) => {
    let id = c.id || `s${i + 1}`;
    while (used.has(id)) id = `s${++n}`;
    used.add(id);
    return { ...c, id };
  });
  return { ...s, clips };
}

/** Where Claude saw the aircraft. Null: it is not whole in every picture, or there is none. */
export const framesSchema = z.object({
  clips: z.array(z.object({ picture: z.string(), box: boxSchema.nullable() })),
});

// The picture. The numbers are those of the skill's `short.mjs`.
const COLUMN = 608;
const FILL = 0.86;
/** What a full clip shows of the game: a column that fills the screen, or a wider band across its middle. */
export function windowOf(box: Box | null): {
  readonly kind: 'column' | 'band';
  readonly x: number;
  readonly w: number;
} {
  const b = box ?? WHOLE;
  const middle = (b.left + b.right) / 2;
  const need = (b.right - b.left) / FILL;
  const kind = need <= COLUMN ? 'column' : 'band';
  const w = kind === 'column' ? COLUMN : Math.round(Math.min(1920, need) / 2) * 2;
  return { kind, w, x: Math.max(0, Math.min(1920 - w, Math.round(middle - w / 2))) };
}

// Time ---------------------------------------------------------------------------------------------
export interface ShortTake {
  readonly seg: string;
  readonly seconds: number;
  readonly camera: readonly number[];
  /** Its app was filmed, as a file of its own. */
  readonly app: boolean;
}
const JOIN = 0.3;
/** What is shown of a clip: the script keeps only its longest shot, as a camera change would jump. */
export function shownOf(c: ShotRange, camera: readonly number[]): { in: number; out: number } {
  const edges = [c.in, ...camera.filter((t) => t > c.in + 0.02 && t < c.out - 0.02), c.out];
  let best = { in: c.in, out: edges[1] ?? c.out };
  for (let i = 1; i < edges.length - 1; i++) {
    const s = { in: edges[i] ?? 0, out: edges[i + 1] ?? 0 };
    if (s.out - s.in > best.out - best.in) best = s;
  }
  return best;
}
/** Its clips on its own time, as those of a film. */
export function layoutShort(s: Short, takes: readonly ShortTake[]): Placed[] {
  let at = 0;
  return s.clips.map((c, i) => {
    const shown = shownOf(c, takes.find((t) => t.seg === c.seg)?.camera ?? []);
    const from = at;
    const to = from + (shown.out - shown.in);
    at = to - JOIN;
    return {
      ...{ clip: { id: String(i), seg: c.seg, in: c.in, out: c.out }, id: String(i), from, to },
      parts: [{ from, to, ...shown, seg: c.seg, lead: i ? JOIN / 2 : 0, black: false }],
    };
  });
}
export const shortSeconds = (s: Short, takes: readonly ShortTake[]): number =>
  layoutShort(s, takes).at(-1)?.to ?? 0;

/** The end screen: how long it lasts, and how long the logo stays on the first shot. */
export const SHORT_END = 4;
export const SHORT_MARK = 1.6;
/**
 * What moves in the frame of the end screen: the calm shot the film ends on, else the last one of the Short that is
 * from outside. Null when it has no end screen.
 */
export function shortEnd(
  s: Omit<Short, 'id'>,
  takes: readonly ShortTake[],
  film: Cut | null,
): ShotRange | null {
  if (!s.branding) return null;
  const outside = s.clips.filter((c) => c.layout === 'full' && !c.inside);
  const plain = film && !isDrawn(film.outro) ? [film.outro] : [];
  const ends = film && shotsOf(film, 'outro').length ? shotsOf(film, 'outro') : plain;
  const from = [...ends.toReversed(), ...outside.toReversed(), ...s.clips.toReversed()];
  const usable = from.flatMap((c): ShotRange[] => {
    const take = takes.find((t) => t.seg === c.seg);
    if (!take || c.out > take.seconds + 0.05) return [];
    const shown = shownOf(c, take.camera);
    return [{ seg: c.seg, in: shown.in, out: Math.min(shown.out, shown.in + SHORT_END) }];
  });
  return usable.find((x) => x.out - x.in >= 2) ?? usable.find((x) => x.out - x.in >= 1) ?? null;
}
/** The Short with the shot of its end screen as its last clip. `short.mjs` shows it across the middle. */
export const withEnd = <T extends Omit<Short, 'id'>>(s: T, end: ShotRange | null): T =>
  end
    ? {
        ...s,
        clips: [
          ...s.clips,
          {
            ...{ id: '', seg: end.seg, in: end.in, out: end.out, layout: 'full', inside: false },
            ...{ title: '', sub: '', text: '', box: WHOLE },
          },
        ],
      }
    : s;

/** Lines of at most `width` letters. */
export function rowsOf(text: string, width: number): string[] {
  const rows: string[] = [];
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const last = rows.at(-1);
    if (last !== undefined && last.length + 1 + w.length <= width)
      rows[rows.length - 1] = `${last} ${w}`;
    else rows.push(w);
  }
  return rows;
}
/** How many letters fit beside each other, and in how many rows. The skill sets a longer caption smaller. */
export const FITS = {
  full: { title: [13, 1], sub: [34, 1], text: [16, 3] },
  split: { title: [0, 0], sub: [34, 1], text: [28, 2] },
} as const;
const fits = (text: string, [width, rows]: readonly [number, number]) => {
  const r = rowsOf(text, width);
  return r.length <= rows && r.every((x) => x.length <= width);
};

export interface ShortProblem {
  /** The place of the clip, or null for the whole Short. */
  readonly clip: number | null;
  readonly text: string;
  /** It can't be made like this. The others only make it weaker. */
  readonly stops: boolean;
}
export function shortProblems(
  s: Short,
  takes: readonly ShortTake[],
  /** With its end screen. */
  seconds = shortSeconds(s, takes),
): ShortProblem[] {
  const out: ShortProblem[] = [];
  const say = (clip: number | null, stops: boolean, text: string) =>
    out.push({ clip, stops, text });
  s.clips.forEach((c, i) => {
    const take = takes.find((t) => t.seg === c.seg);
    if (!take) {
      say(i, true, 'Its footage is not in this flight.');
      return;
    }
    if (c.out > take.seconds + 0.05) say(i, true, 'It goes past the end of its footage.');
    const shown = shownOf(c, take.camera);
    if (shown.out - shown.in < 1) say(i, true, 'It is shorter than a second.');
    else if (shown.out - shown.in < c.out - c.in - 0.1)
      say(i, false, 'The camera changes in it, so only its longest shot is shown.');
    if (c.layout === 'split' && !take.app)
      say(i, true, 'The app was not filmed there. Show the game on the whole screen.');
    for (const k of ['title', 'sub', 'text'] as const)
      if (c[k] && !(k === 'title' && c.layout === 'split') && !fits(c[k], FITS[c.layout][k]))
        say(i, false, `Its ${NAMES[k]} is too long for the screen: “${c[k]}”.`);
  });
  if (s.clips.length < 2) say(null, true, 'A Short needs two shots or more.');
  const inside = s.clips.map((c) => c.layout === 'split' || c.inside);
  if (inside.filter((x, i) => x && !inside[i - 1]).length > 1)
    say(null, true, 'It goes inside the aircraft more than once. Keep one of those shots.');
  const [first] = s.clips;
  if (first && first.out - first.in > 2.5)
    say(0, false, 'The first shot is longer than 2.5 seconds: viewers decide in three.');
  if (seconds > 180) say(null, true, 'It is longer than 3 minutes, the most a Short may last.');
  else if (seconds > 60) say(null, false, 'It is longer than a minute. Most work best below that.');
  return out;
}
const NAMES = { title: 'title', sub: 'small line', text: 'caption' } as const;
/**
 * A caption in its rows, on a full shot about as long as each other. One that is too long gets longer rows, never more
 * of them than there is room for.
 */
export function captionRows(text: string, layout: ShortClip['layout']): string[] {
  const [width, most] = FITS[layout].text;
  let rows = rowsOf(text, width);
  if (layout === 'split') return rows;
  for (let w = width + 1; rows.length > most; w++) rows = rowsOf(text, w);
  for (let w = Math.max(0, ...rows.map((r) => r.length)) - 1; w > 0; w--) {
    const even = rowsOf(text, w);
    if (even.length > rows.length || even.some((r) => r.length > w)) break;
    rows = even;
  }
  return rows;
}

const colour = z.string().regex(/^0x[0-9a-f]{6}$/i);
/** The `brand.json` of a product, as the skill writes it: what the end screen takes from it. */
export const brandSchema = z.object({
  logo: z.string().regex(/^[\w.-]+$/),
  accent: colour,
  frame: colour,
  button: colour.optional(),
  sea: z.tuple([colour, colour]).optional(),
});

/** The file the skill's `short.mjs` reads. */
export function shortSpec(s: Short, accent?: string) {
  return {
    transition: JOIN,
    ...(accent ? { accent } : {}),
    clips: s.clips.map((c) => {
      const b = c.box ?? WHOLE;
      const text = captionRows(c.text, c.layout).join('\n');
      const titled = c.layout === 'full' && c.title !== '';
      return {
        ...{ seg: c.seg, in: c.in, out: c.out, layout: c.layout },
        subject: [b.left, b.top, b.right, b.bottom],
        ...(c.inside ? { inside: true } : {}),
        ...(titled ? { title: c.title } : {}),
        ...(c.sub ? { [titled ? 'sub' : 'label']: c.sub } : {}),
        ...(text ? { text } : {}),
      };
    }),
  };
}

export interface ShortView {
  readonly id: string;
  readonly seconds: number;
  readonly problems: readonly ShortProblem[];
  /** The finished video, inside the flight's folder. */
  readonly file: string | null;
  readonly at: number;
  /** The video is what is on the page. */
  readonly current: boolean;
  /** The credit its music asks for. */
  readonly credit: string;
}
export interface ShortsView {
  readonly shorts: Shorts;
  readonly views: readonly ShortView[];
  /** Takes whose app can be shown under the game. */
  readonly apps: readonly string[];
  /** Why no logo and end screen can be drawn on this PC, in words; empty when they can. */
  readonly noBranding: string;
  /** The film has music that a Short can use. */
  readonly music: boolean;
}
