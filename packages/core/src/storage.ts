/** What flights take on the disk, what may be removed from them (ADR 0008), and whether new work fits. */

/** Bytes of a part of a flight. `shared` is data that lives elsewhere too: it takes no extra room. */
export interface Part {
  readonly own: number;
  readonly shared: number;
}
export interface Sizes {
  readonly recordings: Part;
  readonly editing: Part;
  readonly films: Part;
  readonly other: Part;
  /** Bytes that "Free up space" would give back now. */
  readonly freeable: number;
}
export interface FlightSize {
  readonly id: string;
  readonly title: string;
  readonly at: number;
  /** Bytes of editing files that were removed and not made again; 0 is none. */
  readonly freed: number;
  /** Null while it can't be read without disturbing a recording. */
  readonly sizes: Sizes | null;
}
export interface StorageView {
  /** The disk of the flights folder, such as "F:". */
  readonly disk: string;
  readonly free: number | null;
  readonly recording: boolean;
  readonly flights: readonly FlightSize[];
}
export const ownBytes = (s: Sizes): number =>
  s.recordings.own + s.editing.own + s.films.own + s.other.own;
export const sharedBytes = (s: Sizes): number =>
  s.recordings.shared + s.editing.shared + s.films.shared + s.other.shared;

/** Paths here are inside the flight's folder, with "/" on every system. */
export type SizeKind = 'recordings' | 'editing' | 'films' | 'other';
export function kindOfFile(path: string): SizeKind {
  if (LEFTOVER.test(path) || PART.test(path)) return 'editing';
  if (/^(video|studio\/source)\//.test(path)) return 'recordings';
  if (
    /^(segments|edit|studio\/takes|studio\/sheets|studio\/music|studio\/bookends)\/|^studio\/picture\.mp4$/.test(
      path,
    )
  )
    return 'editing';
  if (/^(publish|shorts)\/|^final[\w.-]*$/.test(path)) return 'films';
  return 'other';
}

export const AGAIN = ['copies', 'previews', 'sheets', 'work', 'leftovers'] as const;
export type Again = (typeof AGAIN)[number];
const LEFTOVER =
  /^studio\/((preview|render)\.mp4|cover\.part\.jpg|mix(-voice|-words)?\.mp4(\.(mix|vox|silence)\.wav|\.(effects|cues|captions)\.json)?|short-(render|branded)\.mp4|[\w.-]+\.join\.mkv|bookends\/(highlight\/)?segments\/[\w.-]+\.mp4)$|^segments\/_(opener|outro)\.(game\.)?mp4(\.cuts\.json)?$/;
const PART = /^(studio\/source\/[\w.-]+|video\/[\w.-]+\/(game|game-fixed|app)\.\w+)\.part$/;
/** The contact sheets of a cut. No take's name can start like this. */
export const FILM_SHEET = '_film-';
/** Pictures to read the aircraft's place on, for a Short. */
export const SHORT_SHEET = '_short-';
/** Pictures for Claude to read what was flown, and charts to read points off. */
export const CHART_SHEET = '_chart-';
/** What says that a take was prepared. Removed first: a take must never look ready without its files. */
export const preparedMarks = (take: string): string[] => [
  `studio/takes/${take}.json`,
  `studio/takes/${take}.copied`,
];
/**
 * The files the app can make again, and nothing else: a name that is not listed here is never removed.
 * `takes` are the takes that were prepared here and whose recording is still there.
 */
export function madeAgain(path: string, takes: ReadonlySet<string>): Again | null {
  const [, dir = '', name = ''] = /^(.*)\/([^/]+)$/.exec(path) ?? [];
  if (LEFTOVER.test(path)) return 'leftovers';
  const of = (endings: readonly string[]) =>
    endings.some((e) => name.endsWith(e) && takes.has(name.slice(0, -e.length)));
  switch (dir) {
    case 'segments':
      return of(['.game.mp4', '.pip.mp4', '.mp4', '.game.mp4.cuts.json']) ? 'copies' : null;
    case 'studio/takes':
      // The poster, the flight's large picture and the spoken lines stay: they are small, and the pages show them.
      return of(['.proxy.mp4', '.thumbs.jpg', '.wave.png', '.json', '.copied']) ? 'previews' : null;
    case 'studio/sheets':
      return /^(_film-\d+|_short-\d+-\d+|_chart-[\w-]+)\.jpg$/.test(name) ||
        takes.has(/^(.+)-\d+\.jpg$/.exec(name)?.[1] ?? '')
        ? 'sheets'
        : null;
    case 'edit':
      return /^((clip|join)-\d{2,}\.mp4|join\.wav)$/.test(name) ? 'work' : null;
    case 'edit/short':
      // What the skill's `short.mjs` names there.
      return /^((grid|caption)-\d{2,}\.png|caption-\d{2,}\.html|p\d{2,}\.mp4|t\d+\.txt|join-\d{2,}\.mp4|join\.(wav|txt))$/.test(
        name,
      )
        ? 'work'
        : null;
    case 'studio/bookends/package/bookends':
    case 'studio/bookends/highlight/package/bookends':
      // The moving pages, as the skill's `bookends.mjs` names them. The pictures of them stay: they are small.
      return /^(title|outro)\.mov(\.key|\.txt|\.part\d\.mov)?$/.test(name) ? 'work' : null;
    case 'studio/music':
      return name === 'music.wav' ? 'work' : null;
    case 'studio':
      // The film before its music: the next render makes it again.
      return name === 'picture.mp4' ? 'work' : null;
    default:
      return PART.test(path) ? 'leftovers' : null;
  }
}

export interface FreePlan {
  readonly files: readonly {
    readonly path: string;
    readonly bytes: number;
    readonly kind: Again;
  }[];
  readonly bytes: number;
  /** Names this exact list: what is removed is what was shown. */
  readonly stamp: string;
  /** Why nothing can be removed, in words; empty when it can. */
  readonly refused: string;
}
export type BinState = 'ready' | 'small' | 'off' | 'unknown';
export interface DeletePlan {
  readonly bytes: number;
  readonly shared: number;
  /** Files of the recordings that exist nowhere else that is known. */
  readonly onlyHere: readonly string[];
  /** Where the others were opened from. */
  readonly origin: string | null;
  readonly recordings: number;
  readonly bin: BinState;
  readonly cost: number;
  readonly refused: string;
}

// Room ---------------------------------------------------------------------------------------------
/** Bytes a second of film takes, measured on a 100-minute flight. They are estimates, and said to be. */
const RATE = {
  recorded: 0.72e6,
  editing: 1.1e6,
  preview: 0.1e6,
  join: 0.5e6,
  film: 1.4e6,
} as const;
const SPARE = 5e9;
export type RoomState = 'ok' | 'tight' | 'no';
export interface Need {
  /** Bytes that are certain, such as a copy. */
  readonly sure: number;
  /** An estimate of the rest. */
  readonly guess: number;
  /** Whether the estimate rests on a known length. */
  readonly known: boolean;
}
/** Refuses only what can't fit: an estimate may be half wrong, and one from a file's size alone much more. */
export function roomState(free: number | null, need: Need): RoomState {
  if (free === null) return 'ok';
  if (free < need.sure + (need.known ? need.guess / 2 : 0)) return 'no';
  return free < need.sure + need.guess + SPARE ? 'tight' : 'ok';
}

/** Footage to prepare. Sizes in bytes; `seconds` null when its length is not known. */
export interface Footage {
  readonly seconds: number | null;
  readonly game: number;
  readonly sound: number;
  readonly app: boolean;
  /** Recorded as separate files, not one video from elsewhere. */
  readonly recorded: boolean;
  /** Has the skill's repaired copy of the picture already. */
  readonly mended: boolean;
  /** Its editing copy is whole: only the preview is missing. */
  readonly copied: boolean;
}
/** What preparing writes: what stays for every take, and the largest file that is there for a while. */
export function prepareNeed(list: readonly Footage[]): Omit<Need, 'sure'> {
  let keep = 0;
  let passing = 0;
  for (const f of list) {
    const s = f.seconds ?? f.game / RATE.recorded;
    if (f.copied) {
      keep += s * RATE.preview;
      continue;
    }
    keep += s * RATE.editing + (f.recorded ? f.sound : 0);
    if (f.recorded && f.app) {
      keep += f.mended ? 0 : f.game;
      passing = Math.max(passing, s * RATE.join);
    } else if (f.recorded) passing = Math.max(passing, f.game + f.sound);
  }
  return { guess: keep + passing, known: list.every((f) => f.seconds !== null) };
}
export const filmBytes = (seconds: number): number => seconds * RATE.film;
/** A film is encoded clip by clip, joined, then written: about four times its size while it renders. */
export const renderNeed = (seconds: number, already: number): Need => ({
  sure: 0,
  guess: Math.max(seconds * RATE.film, seconds * RATE.film * 4 - already),
  known: true,
});

export interface OpeningRoom {
  /** Bytes to copy, because the footage is on another disk; 0 is none. */
  readonly copy: number;
  readonly editing: number;
  readonly free: number | null;
  readonly state: RoomState;
  /** The disks of the flights folder and of the footage. */
  readonly disk: string;
  readonly from: string;
}
