import { z } from 'zod';
import type { Placed } from './film';

/** What a film sounds like beyond its own recording: the music, and how it sits with the flight (ADR 0012). */

/** The composer's styles, by the names of the music skill. The first ones sound like real instruments. */
export const MUSIC_STYLES = {
  'piano-strings': 'Piano and strings',
  pastoral: 'Harp and flute',
  fingerstyle: 'Guitar and cello',
  celtic: 'Celtic flute and fiddle',
  soaring: 'Soaring strings and horn',
  folk: 'Folk guitar',
  jazz: 'Jazz trio',
  waltz: 'Piano waltz',
  ambient: 'Slow ambient',
  lofi: 'Lo-fi beats',
  synthwave: 'Synthwave',
  house: 'House',
  rock: 'Rock',
  funk: 'Funk',
  epic: 'Epic trailer',
  tension: 'Tension',
} as const;
export type MusicStyle = keyof typeof MUSIC_STYLES;
const STYLE_IDS = Object.keys(MUSIC_STYLES) as [MusicStyle, ...MusicStyle[]];

/** Claude's idea of the music: words to search with, styles to compose, and how it follows the film. */
export const musicBriefSchema = z.object({
  say: z.string(),
  search: z.array(z.string().trim().min(2).max(60)).min(1).max(4),
  styles: z.array(z.enum(STYLE_IDS)).min(2).max(4),
  /** From the clip on: 0 is a held chord, 3 is everything. */
  energy: z.array(z.object({ clip: z.string(), level: z.number().int().min(0).max(3) })).max(12),
  /** Clips that begin on an accent. */
  hits: z.array(z.string()).max(8),
});
export type MusicBrief = z.infer<typeof musicBriefSchema>;

/** What the user says of a file of their own: whose it is, and so what it may be used for. */
export const LICENCES = ['own', 'cc0', 'cc-by', 'standard'] as const;
export const termsSchema = z
  .object({ licence: z.enum(LICENCES), credit: z.string().trim().max(500).default('') })
  .refine((t) => t.licence !== 'cc-by' || t.credit !== '', {
    path: ['credit'],
    message: 'This licence asks for a credit.',
  });
export type Terms = z.infer<typeof termsSchema>;

export const LEVELS = ['under', 'lead'] as const;
/** A film had one track, or null for none, before it could have several. */
const withUse = (s: unknown): unknown => {
  if (typeof s !== 'object' || s === null || 'use' in s || !('music' in s)) return s;
  const { music, ...rest } = s;
  return { ...rest, use: typeof music === 'string' ? [music] : [] };
};
export const MAX_TRACKS = 40;
/** What the user chose, in studio/sound.json. */
export const soundSchema = z.preprocess(
  withUse,
  z.object({
    /** Ids of the tracks the film may have. None: it has its own sound only. */
    use: z.array(z.string().max(400)).max(MAX_TRACKS).default([]),
    level: z.enum(LEVELS).default('under'),
    /** Of the user's own files, by id. */
    terms: z.record(z.string(), termsSchema).default({}),
  }),
);
export type Sound = z.infer<typeof soundSchema>;

export interface Track {
  /** Its path inside `music/`. */
  readonly id: string;
  readonly kind: 'composed' | 'found' | 'own';
  readonly title: string;
  readonly by: string;
  /** What to listen to, inside the flight's folder. */
  readonly file: string;
  readonly at: number;
  /** Its page, where the licence can be checked. */
  readonly page: string;
  /** Null: the user has not said yet. */
  readonly licence: 'by' | 'cc0' | 'pdm' | Terms['licence'] | null;
  readonly credit: string;
}
const scoreParts = z
  .array(
    z.object({
      /** It begins with this clip, or with `intro` or `outro`, and lasts until the next part. */
      clip: z.string().max(60),
      /** Null: the flight alone is heard. */
      track: z.string().max(400).nullable(),
      /** Seconds into the track. */
      from: z.number().min(0).max(36_000),
      /** In dB, beside the level of the music in the film. */
      gain: z.number().min(-12).max(0),
      why: z.string().max(400),
    }),
  )
  .max(24);
/** What Claude answers: which music carries which part of the story. */
export const scoreSchema = z.object({
  say: z.string(),
  parts: scoreParts,
  left: z.array(z.object({ track: z.string(), why: z.string().max(400) })),
});
export type Score = z.infer<typeof scoreSchema>;
/** The same as it is kept, in studio/music-plan.json. */
export const musicPlanSchema = z.object({
  /** The tracks it was made from. */
  asked: z.array(z.string()),
  parts: scoreParts,
  /** Tracks that were left out, and why. */
  left: z.record(z.string(), z.string()),
});
export type MusicPlan = z.infer<typeof musicPlanSchema>;
/** What is measured of a track, as nobody here can listen to it. */
export interface HeardTrack {
  readonly seconds: number;
  readonly bpm: number | null;
  /** Where its phrases begin, in seconds: a place to start from. */
  readonly phrases: readonly number[];
  /** How loud each stretch of `every` seconds is, in dB below its loudest one. */
  readonly every: number;
  readonly energy: readonly number[];
}
/** Claude's answer as it is kept. A track starts on a phrase, and each one that is not used has a reason. */
export function keepScore(
  score: Pick<Score, 'parts' | 'left'>,
  heard: ReadonlyMap<string, HeardTrack>,
): MusicPlan {
  const asked = [...heard.keys()];
  const parts = score.parts
    .filter((p) => p.track === null || heard.has(p.track))
    .map((p) => {
      const { phrases = [], seconds = 0 } = (p.track !== null && heard.get(p.track)) || {};
      if (p.from >= seconds) return { ...p, from: 0 };
      const near = phrases.toSorted((a, b) => Math.abs(a - p.from) - Math.abs(b - p.from))[0];
      return { ...p, from: p.from > 0 && near !== undefined ? near : p.from };
    });
  const why = new Map(score.left.map((l) => [l.track, l.why]));
  return {
    asked,
    parts,
    left: Object.fromEntries(
      asked
        .filter((id) => !parts.some((p) => p.track === id))
        .map((id) => [id, why.get(id) || 'Claude found no place for it in this film.']),
    ),
  };
}
/** One stretch of the film and its music. */
export interface MusicPart {
  readonly track: string | null;
  /** On the film. */
  readonly at: number;
  readonly to: number;
  readonly from: number;
  readonly gain: number;
  readonly why: string;
}
/** Shorter than this, music has begun and is gone again. In a very short film, a quarter of it. */
const PART = 8;
/** As long as each track gets at least when nobody chose where they go. */
const SHARE = 30;
/**
 * The music of a film from its start to its end. One track is there throughout. Several follow the plan, as far as its
 * clips and tracks are still there; without a plan they take turns, each from the start of a clip.
 */
export function musicParts(
  plan: MusicPlan | null,
  use: readonly string[],
  film: readonly Placed[],
): MusicPart[] {
  const end = film.at(-1)?.to ?? 0;
  const [first] = use;
  if (first === undefined || end <= 0) return [];
  const all = { track: first, at: 0, to: end, from: 0, gain: 0, why: '' };
  if (use.length === 1) return [all];
  const start = new Map(film.map((p) => [p.id, p.from]));
  let parts = (plan?.parts ?? [])
    .flatMap(({ clip, ...p }) => {
      const at = start.get(clip);
      return at === undefined || (p.track !== null && !use.includes(p.track)) ? [] : [{ ...p, at }];
    })
    .sort((a, b) => a.at - b.at);
  if (!parts.some((p) => p.track !== null)) {
    const n = Math.max(1, Math.min(use.length, Math.floor(end / SHARE)));
    const starts = film.map((p) => p.from);
    const near = (t: number) =>
      starts.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), 0);
    parts = use.slice(0, n).map((track, i) => ({
      ...{ track, from: 0, gain: 0, why: '' },
      at: i ? near((i * end) / n) : 0,
    }));
  }
  const least = Math.min(PART, end / 4);
  const out: MusicPart[] = [];
  for (const [i, p] of parts.entries()) {
    const to = parts[i + 1]?.at ?? end;
    const last = out.at(-1);
    // Whatever begins the film begins with it.
    const at = last ? p.at : 0;
    if (last && (last.track === p.track || to - at < least)) out[out.length - 1] = { ...last, to };
    else if (!last && to - at < least && i < parts.length - 1) continue;
    else out.push({ ...p, at, to });
  }
  return out;
}
/** Where a stretch of so many seconds is loudest, on average: at the start of the track or of one of its phrases. */
export function strongest(heard: HeardTrack, seconds: number): number {
  const { every, energy } = heard;
  const loud = (from: number) =>
    energy.reduce((sum, level, i) => {
      const shared = Math.min(from + seconds, (i + 1) * every) - Math.max(from, i * every);
      return sum + level * Math.max(0, shared);
    }, 0);
  const starts = [0, ...heard.phrases.filter((p) => p + seconds <= heard.seconds)];
  return starts.reduce((best, at) => (loud(at) > loud(best) ? at : best));
}
/** The music of a video as its preview plays it, before there is a mix. */
export interface Tune {
  /** The whole track, inside the flight's folder. */
  readonly file: string;
  /** What was measured of it. Null for composed music: only its sample is there before the video is made. */
  readonly heard: HeardTrack | null;
}
/** Where in its track the preview is, and whether the track is repeated there, as it is too short for the video. */
export function tuneAt(tune: Tune, at: number, seconds: number, lasts: number) {
  const { heard } = tune;
  const whole = heard !== null && heard.seconds > seconds;
  if (whole) return { at: strongest(heard, seconds) + at, repeats: false };
  return { at: lasts > 0 ? at % lasts : at, repeats: true };
}
/** The track that is heard in the film where a Short was cut out of it, so that both belong together. */
export function trackFor(
  parts: readonly MusicPart[],
  film: readonly Placed[],
  short: readonly Placed[],
): string | null {
  const shot = short[0]?.parts[0];
  const at = (shot && onFilm(film, shot.seg, shot.in, shot.out)[0]?.[0]) ?? 0;
  const far = (p: MusicPart) => Math.max(0, p.at - at, at - p.to + 0.01);
  return (
    parts.filter((p) => p.track !== null).toSorted((a, b) => far(a) - far(b))[0]?.track ?? null
  );
}

export interface SoundView {
  readonly brief: MusicBrief | null;
  readonly tracks: readonly Track[];
  /** Ids of the tracks the film may have. */
  readonly use: readonly string[];
  /** Where they play in the cut as it is now. */
  readonly parts: readonly MusicPart[];
  /** Where each clip begins on the film. */
  readonly starts: readonly { readonly clip: string; readonly at: number }[];
  /** Tracks Claude left out, and why. */
  readonly left: Readonly<Record<string, string>>;
  /** Tracks that nobody has found a place for yet. */
  readonly waiting: readonly string[];
  readonly level: Sound['level'];
  /** What to install before music can be made or mixed; empty when nothing is missing. */
  readonly missing: string;
}

/** Files a browser plays and ffmpeg reads. */
export const MUSIC_FILE = /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i;
export const MAX_MUSIC_BYTES = 300 << 20;

/** The windows of the film in which something of a take is heard. Times of the take in, times of the film out. */
export function onFilm(
  film: readonly Placed[],
  seg: string,
  t0: number,
  t1: number,
): [number, number][] {
  return film
    .flatMap((p) => p.parts)
    .filter((s) => s.seg === seg)
    .flatMap((s): [number, number][] => {
      const a = Math.max(t0, s.in);
      const b = Math.min(t1, s.out);
      if (b <= a) return [];
      const at = (t: number) => s.from + ((t - s.in) / (s.out - s.in)) * (s.to - s.from);
      return [[at(a), at(b)]];
    });
}
/** Windows in order, those that touch made one: a mix that goes up and down between two words pumps. */
export function joined(
  windows: readonly (readonly [number, number])[],
  gap = 1,
): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of windows.toSorted((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export interface ScoreSpec {
  readonly duration: number;
  readonly bpm: number;
  readonly sections: readonly { readonly at: number; readonly energy: number }[];
  readonly hits: readonly { readonly at: number; readonly soft: true }[];
  readonly end: 'ring';
}
/**
 * What the composer is asked for: the brief on this film. Sections go to the nearest bar and accents to the
 * nearest beat of the sample's tempo, as a bar that is cut short is heard as a stumble.
 */
export function scoreSpec(
  brief: Pick<MusicBrief, 'energy' | 'hits'> | null,
  film: readonly Placed[],
  duration: number,
  tempo: { readonly bpm: number; readonly beats: number },
): ScoreSpec {
  const beat = 60 / tempo.bpm;
  const bar = beat * tempo.beats;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const start = new Map(film.map((p) => [p.id, p.from]));
  const wanted = brief?.energy.length
    ? brief.energy
    : [
        { clip: film[1]?.id ?? '', level: 2 },
        { clip: film[Math.floor(film.length * 0.6)]?.id ?? '', level: 3 },
      ];
  // The last chord rings out under the ending, however short that is.
  const ending = Math.max(
    bar,
    Math.floor(Math.min(start.get('outro') ?? Infinity, duration - 3) / bar) * bar,
  );
  const bars = new Map([[0, 1]]);
  for (const { clip, level } of wanted) {
    const at = start.get(clip);
    if (at === undefined || clip === 'outro') continue;
    const on = Math.round(at / bar) * bar;
    if (on < ending - 1e-6) bars.set(r3(on), level);
  }
  const sections = [...bars]
    .sort(([a], [b]) => a - b)
    .map(([at, energy]) => ({ at, energy }))
    .filter((s, i, all) => i === 0 || s.energy !== all[i - 1]?.energy);
  if (ending < duration - 1) sections.push({ at: r3(ending), energy: 0 });
  const hits = [
    ...new Set(
      (brief?.hits ?? []).flatMap((id) => {
        const at = start.get(id);
        const on = r3(Math.round((at ?? 0) / beat) * beat);
        return on > 0 && on < duration - 1 ? [on] : [];
      }),
    ),
  ].sort((a, b) => a - b);
  return {
    duration: r3(duration),
    bpm: tempo.bpm,
    sections,
    hits: hits.map((at) => ({ at, soft: true as const })),
    end: 'ring',
  };
}
