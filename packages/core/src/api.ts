import { z } from 'zod';
import type { Critique, Proposal, StyleOffer } from './proposal';
import type { CopyPiece, KitBack, KitChoices } from './kit';
import type { Posted } from './posted';
import type { Cut, BestTake } from './edl';
import type { Moment, ProfilePoint } from './moments';
import { DIRECTOR_MODES, type DirectorView, type ShotPlan } from './director';
import { FIRST_FORMATS, FORMAT, formatSchema, type Format } from './format';
import { abilitiesSchema, thinkingSchema, workSchema } from './may';
import type { Phase } from './telemetry';
import type { SpentRow } from './usage';

/** What the server and the web app say to each other. */
/** What the studio does by itself when a recording ends, in this order (ADR 0010). */
export const LANDING_STEPS = ['charts', 'cut', 'critic', 'render'] as const;
export type LandingStep = (typeof LANDING_STEPS)[number];
export const LANDINGS = ['nothing', 'cut', 'critic', 'film'] as const;
export type LandingChoice = (typeof LANDINGS)[number];
const STEPS: Record<LandingChoice, LandingStep[]> = {
  nothing: [],
  cut: ['cut'],
  critic: ['cut', 'critic'],
  // No critic: its changes would wait, and the film would be out of date as soon as one is taken.
  film: ['cut', 'render'],
};
export const landingSteps = (c: LandingChoice, charts = false): LandingStep[] => [
  ...(charts && c !== 'nothing' ? (['charts'] as const) : []),
  ...STEPS[c],
];
export const STYLE_TEXT = 4000;
/** The most thumbnails a kit asks of Claude for one video: each one costs. */
export const MOST_THUMBNAILS = 8;
const thumbnails = z.number().int().min(1).max(MOST_THUMBNAILS);
export const settingsSchema = z.object({
  library: z.string().default(''),
  remoteCockpit: z.string().default(''),
  monitor: z.number().int().min(0).max(8).default(0),
  audioDevice: z.string().default('Speakers'),
  encoder: z.enum(['h264_nvenc', 'libx264']).default('h264_nvenc'),
  capture: z.enum(['ddagrab', 'gfxcapture']).default('ddagrab'),
  appWindow: z
    .string()
    .regex(/^(-?\d+,-?\d+)?$/)
    .default(''),
  /** For every kind of work that has none of its own in `work`. */
  ...thinkingSchema.shape,
  work: workSchema.default({}),
  /** What Claude may do in a conversation (ADR 0023). */
  may: abilitiesSchema.default(abilitiesSchema.parse({})),
  /** Dollars one request may cost; null is no limit. */
  cap: z.number().min(0.05).max(1000).nullable().default(null),
  /** Dollars in a calendar month from which the app warns. It never stops a request. */
  monthly: z.number().min(1).max(100_000).nullable().default(null),
  /** How far Claude goes by itself after a recording. */
  landing: z.enum(LANDINGS).default('critic'),
  /** Whether it finds the flight's charts first. Off with `landing` at "nothing". */
  charts: z.boolean().default(true),
  /** How the user likes their films, in words. Sent with every cut, note and critique. */
  style: z.string().max(STYLE_TEXT).default(''),
  /** How many thumbnails a new publish kit has, for each kind of video. */
  thumbnails: z
    .object({
      film: thumbnails.default(5),
      highlight: thumbnails.default(3),
      short: thumbnails.default(3),
    })
    .default({ film: 5, highlight: 3, short: 3 }),
  /** Kinds of film the user makes again and again. */
  formats: z.array(formatSchema).max(FORMAT.most).default(FIRST_FORMATS),
  /** Who moves the camera during a recording. */
  director: z.enum(DIRECTOR_MODES).default('suggest'),
  /** Lets paired devices on this network use the app. */
  remote: z.boolean().default(false),
});
export type Settings = z.infer<typeof settingsSchema>;

export type RecordMode = 'game' | 'app';
/** What the app can install by itself when it is missing. Each has the name of its check. */
export const SETUPS = ['ffmpeg', 'skills', 'sound', 'music'] as const;
export type SetupId = (typeof SETUPS)[number];
export interface Check {
  readonly id: string;
  readonly name: string;
  readonly state: 'ok' | 'warn' | 'bad';
  readonly text: string;
  readonly fix?: string;
  /** The app can do it when asked. */
  readonly setup?: SetupId;
}
export interface Health {
  readonly take: string;
  readonly seconds: number;
  readonly fps: number;
  readonly freezes: number;
  readonly frozenSeconds: number;
  readonly soundGaps: number;
  readonly soundLevel: number | null;
  readonly verdict: 'good' | 'fair' | 'poor';
  readonly text: string;
}

export const recordingSchema = z.object({
  flight: z.string(),
  take: z.string(),
  mode: z.enum(['game', 'app']),
  test: z.boolean(),
  pid: z.number(),
  startedAt: z.number(),
  beat: z.number(),
  state: z.enum(['starting', 'recording', 'finishing', 'done', 'failed']),
  message: z.string().default(''),
  bytes: z.number().default(0),
  freeBytes: z.number().default(0),
  simulator: z.boolean().default(false),
  aircraft: z.string().default(''),
  phase: z.string().default(''),
  alt: z.number().nullable().default(null),
  ias: z.number().nullable().default(null),
  sound: z.boolean().default(false),
});
export type Recording = z.infer<typeof recordingSchema>;

export type JobKind =
  | 'plan'
  | 'import'
  | 'prepare'
  | 'charts'
  | 'cut'
  | 'note'
  | 'critic'
  | 'render'
  | 'publish'
  /** Pictures of the kit with the user's own words. */
  | 'pictures'
  | 'style'
  | 'music'
  | 'samples'
  | 'search'
  | 'narrate'
  | 'effects'
  | 'shorts'
  | 'highlight'
  | 'opener'
  /** The pictures of the title page and the end screen, drawn again for other words. Shown in the preview only. */
  | 'pages'
  | 'short'
  | 'voice'
  | 'setup-ffmpeg'
  | 'setup-skills'
  | 'setup-sound'
  | 'setup-music'
  | 'chat';
export const SETUP_JOB = {
  ffmpeg: 'setup-ffmpeg',
  skills: 'setup-skills',
  sound: 'setup-sound',
  music: 'setup-music',
} as const satisfies Record<SetupId, JobKind>;
/** Stands where a job has its flight, for work on the PC itself. No folder can have this name. */
export const THE_PC = 'pc:';
export interface Job {
  readonly id: string;
  readonly flight: string;
  readonly kind: JobKind;
  readonly state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
  readonly text: string;
  readonly progress: number | null;
  readonly at: number;
  readonly error: string;
  /** The conversation this job is part of. */
  readonly chat?: string;
}

export interface TakeInfo {
  readonly seg: string;
  readonly seconds: number;
  readonly ready: boolean;
  readonly hasApp: boolean;
  /** When the camera changes in it, in its seconds: the film has a dissolve there. */
  readonly camera: readonly number[];
  readonly thumbs: { readonly every: number; readonly count: number } | null;
  readonly health: Health | null;
  /** Its editing files were removed to free space: they are made again only when asked for. */
  readonly freed: boolean;
}
export interface FlightSummary {
  readonly id: string;
  readonly title: string;
  readonly at: number;
  readonly seconds: number;
  readonly stage: 'empty' | 'recorded' | 'ready' | 'cut' | 'rendered' | 'published';
  readonly poster: string | null;
  /** The altitude over everything filmed, from 0 to 1, evenly apart; empty when it has no shape. */
  readonly outline: readonly number[];
  /** Tells one large picture from the next: 0 until it is made, null when there is nothing to make it from. */
  readonly cover: number | null;
  readonly origin: string | null;
  /** Bytes of editing files that were removed and not made again; 0 is none. */
  readonly freed: number;
  /** What Claude still does by itself, now that the flight has landed. */
  readonly landing: readonly LandingStep[];
  /** Why it does not, in words; empty when nothing held it back. */
  readonly held: string;
  /** Claude made this cut by itself, and nobody has looked at it yet. */
  readonly fresh: boolean;
  /** Changes that wait for an answer: to the film, its highlight and its Shorts. */
  readonly changes: number;
  /** The page of the flight on which they are seen. */
  readonly changesOn: string;
}
export interface FlightView extends FlightSummary {
  readonly folder: string;
  /** What the pilot said the film is about. */
  readonly brief: string;
  /** The kind of film it is, as the format read when it was chosen. */
  readonly format: Format | null;
  /** Changes accepted, rejected or made by hand since the house style was last looked at. */
  readonly choices: number;
  readonly styleOffer: StyleOffer | null;
  readonly takes: readonly TakeInfo[];
  readonly moments: readonly Moment[];
  readonly profile: readonly ProfilePoint[];
  readonly phases: readonly {
    readonly seg: string;
    readonly phase: Phase;
    readonly t0: number;
    readonly t1: number;
  }[];
  readonly best: readonly BestTake[];
  readonly story: string;
  readonly cut: Cut | null;
  /** Pictures of the title page and of the end screen, as the film will show them. Null when they are not made. */
  readonly screens: { readonly title: string | null; readonly end: string | null };
  /** Whether Claude can choose shots for an opening on a map; else why not, in words. */
  readonly noOpener: string;
  readonly revision: string;
  readonly proposal: Proposal | null;
  readonly critique: Critique | null;
  readonly films: readonly {
    readonly file: string;
    readonly bytes: number;
    readonly at: number;
    readonly current: boolean;
    /** Second of the film at which its music ends too early; null when it lasts, or there is none. */
    readonly musicEnds: number | null;
    /** The subtitle file the app wrote beside it. */
    readonly subtitles: string | null;
  }[];
  readonly spent: Spent;
}
export interface Spent {
  readonly requests: number;
  readonly tokens: number;
  readonly cost: number;
  readonly rows: readonly SpentRow[];
}
/** The highlight or a Short with a finished video, and where it stands in the kit. */
export interface KitVideo {
  /** `highlight`, or the number of a Short. */
  readonly of: string;
  readonly name: string;
  /** Its texts in the kit; null when there are none. */
  readonly text: string | null;
  /**
   * `in`: the kit has it. `missing`: made, and not in the kit. `changed`: made again since the kit. `old`: something
   * changed since the video was made, so no kit is made for it.
   */
  readonly state: 'in' | 'missing' | 'changed' | 'old';
}
export interface Kit {
  readonly choices: KitChoices;
  readonly pieces: readonly CopyPiece[];
  readonly videos: readonly KitVideo[];
  /** What the user has posted, by video: see `videoOf`. */
  readonly posted: Readonly<Record<string, Posted>>;
  /** What the user's own words can be put on, by the file of a post's texts. */
  readonly backs: Readonly<Record<string, readonly KitBack[]>>;
  readonly index: string;
  /** What is wrong with a post, by the file of its texts. */
  readonly problems: Readonly<Record<string, string>>;
  /** The film was rendered again after the kit was made, so its chapters and pictures may be wrong. */
  readonly stale: boolean;
}
export interface AppState {
  /** The PC's clock: another device's may be minutes off. */
  readonly now: number;
  /** Whether this page is on the PC itself, not on a paired device. */
  readonly onPc: boolean;
  readonly version: string;
  readonly settings: Settings;
  readonly tools: readonly Check[];
  readonly recording: Recording | null;
  /** Moments marked in the take that runs. */
  readonly marks: number;
  readonly jobs: readonly Job[];
  /** The conversation in which Claude waits for a yes or a no. */
  readonly asks: { readonly flight: string; readonly chat: string } | null;
  readonly mock: boolean;
  readonly director: DirectorView | null;
  /** Claude's shot plan for the next recording. */
  readonly plan: NextPlan | null;
  readonly connections: Connections;
}
/** What Flight-Studio works with, as last seen. `unknown` is said when nothing looked: never a guess. */
export interface Connections {
  readonly simulator: 'up' | 'down' | 'unknown';
  /** Shot Director inside the simulator. `silent`: the simulator answers, the add-on doesn't. */
  readonly camera: 'up' | 'silent' | 'unknown';
  readonly claude: 'signed-in' | 'signed-out' | 'missing' | 'unknown';
  readonly remoteCockpit: 'up' | 'down' | 'unset' | 'unknown';
  readonly phone: {
    readonly on: boolean;
    readonly devices: number;
    readonly problem: string;
  };
}
export interface NextPlan extends ShotPlan {
  readonly cost: number;
}
export interface RemoteView {
  readonly on: boolean;
  readonly addresses: readonly string[];
  readonly code: { readonly text: string; readonly until: number } | null;
  readonly devices: readonly { readonly id: string; readonly name: string; readonly at: number }[];
  readonly problem: string;
}

/** Sent on the event stream every few seconds, so a page knows that the link still lives. */
export const PING = 'ping';

/** The sheet of thumbnails made for every take: small pictures in rows of `columns`. */
export const THUMB = { w: 160, h: 90, columns: 20, max: 400 } as const;
