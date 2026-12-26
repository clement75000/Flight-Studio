import { z } from 'zod';
import type { Placed } from './film';

/** What a voice says over the film, and the words that stand on it (ADR 0014). */

/** The voices of the studio skill, by the names Microsoft gives them. */
export const VOICES = {
  'en-US-AvaMultilingualNeural': { name: 'Ava', text: 'Warm and calm. Speaks most languages.' },
  'en-US-EmmaMultilingualNeural': { name: 'Emma', text: 'Brighter. Speaks most languages.' },
  'en-US-JennyNeural': { name: 'Jenny', text: 'American English.' },
  'en-GB-SoniaNeural': { name: 'Sonia', text: 'British English.' },
} as const;
export type Voice = keyof typeof VOICES;
const VOICE_IDS = Object.keys(VOICES) as [Voice, ...Voice[]];

export const LINE_TEXT = 500;
const spoken = {
  /** The clip it belongs to, or `intro` or `outro`: it moves with it. */
  clip: z.string().max(60),
  /** Seconds after the clip begins. */
  after: z.number().min(0).max(600),
  text: z.string().trim().max(LINE_TEXT),
};
const lineSchema = z.object({ id: z.string().regex(/^n\d{1,4}$/), ...spoken });
export type Line = z.infer<typeof lineSchema>;

/** What Claude answers. */
export const scriptSchema = z.object({
  say: z.string(),
  lines: z
    .array(z.object({ ...spoken, text: spoken.text.min(1) }))
    .min(1)
    .max(40),
});
/** In studio/narration.json. */
export const narrationSchema = z.object({
  /** Laid on the film. A script alone changes nothing. */
  on: z.boolean().default(false),
  voice: z.enum(VOICE_IDS).default('en-US-AvaMultilingualNeural'),
  lines: z.array(lineSchema).max(60).default([]),
  /** Its words stand on the picture too. */
  captions: z.boolean().default(false),
  /** Spoken lines of the flight that stand on the picture, in the user's words: a transcript is often wrong. */
  quotes: z
    .array(z.object({ seg: z.string(), t0: z.number(), text: z.string().trim().max(LINE_TEXT) }))
    .max(100)
    .default([]),
});
export type Narration = z.infer<typeof narrationSchema>;
/** Lines get the ids that tell them apart here. */
export const numbered = (lines: readonly Omit<Line, 'id'>[]): Line[] =>
  lines.map(({ clip, after, text }, i) => ({ id: `n${i + 1}`, clip, after, text }));

export interface LineView {
  readonly id: string;
  /** How long it is spoken; a guess until it has a voice. */
  readonly seconds: number;
  /** Its voice, inside the flight's folder. */
  readonly file: string | null;
  /** Null when its clip is not in the cut any more. */
  readonly at: number | null;
  /** It waits for the line before it, so it comes later than asked. */
  readonly late: boolean;
  /** It goes on after the film ends. */
  readonly over: boolean;
}
export interface QuoteView {
  readonly seg: string;
  readonly t0: number;
  /** On the film, in seconds. */
  readonly at: number;
  /** As it was heard. */
  readonly heard: string;
}
export interface NarrationView {
  readonly script: Narration;
  /** Another script by Claude, while the one there is stays until the user decides. */
  readonly offer: readonly Line[] | null;
  readonly lines: readonly LineView[];
  readonly quotes: readonly QuoteView[];
  readonly missing: string;
}

const PAUSE = 0.6;
/** 140 words a minute. */
export const guessSeconds = (text: string): number =>
  Math.max(1, text.split(/\s+/).filter(Boolean).length / 2.33);
/** Puts lines on the film, in order. Two never speak at once: the second waits. */
export function placeLines(
  lines: readonly {
    readonly id: string;
    readonly clip: string;
    readonly after: number;
    readonly seconds: number;
  }[],
  film: readonly Placed[],
): Pick<LineView, 'id' | 'at' | 'late' | 'over'>[] {
  const start = new Map(film.map((p) => [p.id, p.from]));
  const total = film.at(-1)?.to ?? 0;
  const wanted = lines.map((l) => {
    const from = start.get(l.clip);
    return { ...l, want: from === undefined ? null : from + l.after };
  });
  const place = new Map<string, Pick<LineView, 'id' | 'at' | 'late' | 'over'>>();
  let free = 0;
  for (const l of wanted.toSorted((a, b) => (a.want ?? 0) - (b.want ?? 0))) {
    if (l.want === null) {
      place.set(l.id, { id: l.id, at: null, late: false, over: false });
      continue;
    }
    const at = Math.max(l.want, free);
    const end = at + l.seconds;
    free = end + PAUSE;
    place.set(l.id, { id: l.id, at, late: at - l.want > 1, over: end > total });
  }
  return lines.flatMap((l) => place.get(l.id) ?? []);
}

export interface Caption {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
const ROW = 60;
/** Words on the picture: at most two rows at a time. A long line becomes several, each as long as it is spoken. */
export function captionsOf(text: string, from: number, to: number): Caption[] {
  const rows: string[] = [];
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const last = rows.at(-1);
    if (last !== undefined && last.length + 1 + w.length <= ROW)
      rows[rows.length - 1] = `${last} ${w}`;
    else rows.push(w);
  }
  const pages: string[] = [];
  for (let i = 0; i < rows.length; i += 2) pages.push(rows.slice(i, i + 2).join('\n'));
  const all = pages.reduce((n, p) => n + p.length, 0);
  let at = from;
  return pages.map((p) => {
    const start = at;
    at += ((to - from) * p.length) / all;
    return { from: start, to: at, text: p };
  });
}
/** In order, each gone before the next: two at a time would be written over each other. */
export function inTurn(list: readonly Caption[]): Caption[] {
  const all = list.toSorted((a, b) => a.from - b.from);
  return all
    .map((c, i) => ({ ...c, to: Math.min(c.to, all[i + 1]?.from ?? Infinity) }))
    .filter((c) => c.to - c.from > 0.2);
}
/** A subtitle file, to add to the video where it is posted. */
export function srt(list: readonly Caption[]): string {
  const time = (s: number) => {
    const ms = Math.round(s * 1000);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`;
  };
  return list.map((c, i) => `${i + 1}\n${time(c.from)} --> ${time(c.to)}\n${c.text}\n`).join('\n');
}
