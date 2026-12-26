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
/** What the user chose, in studio/sound.json. */
export const soundSchema = z.object({
  /** A track's id; null is a film with its own sound only. */
  music: z.string().max(400).nullable().default(null),
  level: z.enum(LEVELS).default('under'),
  /** Of the user's own files, by id. */
  terms: z.record(z.string(), termsSchema).default({}),
});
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
export interface SoundView {
  readonly brief: MusicBrief | null;
  readonly tracks: readonly Track[];
  readonly music: string | null;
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
    .filter((p) => p.clip.seg === seg)
    .flatMap((p) => p.parts)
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
