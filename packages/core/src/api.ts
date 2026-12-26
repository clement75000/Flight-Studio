import { z } from 'zod';
import type { Critique, Proposal } from './proposal';
import type { CopyPiece } from './kit';
import type { Ideas } from './ideas';
import type { Cut, BestTake } from './edl';
import type { Moment, ProfilePoint } from './moments';
import { DIRECTOR_MODES, type DirectorView, type PlanOffer, type ShotPlan } from './director';
import type { Phase } from './telemetry';
import type { SpentRow } from './usage';

/** What the server and the web app say to each other. */
export const MODELS = ['', 'opus', 'sonnet', 'haiku', 'fable'] as const;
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
  model: z.enum(MODELS).default(''),
  /** Dollars one request may cost; null is no limit. */
  cap: z.number().min(0.05).max(1000).nullable().default(null),
  /** Dollars in a calendar month from which the app warns. It never stops a request. */
  monthly: z.number().min(1).max(100_000).nullable().default(null),
  /** Who moves the camera during a recording. */
  director: z.enum(DIRECTOR_MODES).default('suggest'),
  /** Lets paired phones and tablets on this network reach the recording page. */
  remote: z.boolean().default(false),
  /** Claude offers ideas by itself when a step is done. Off: only when asked. */
  ideas: z.boolean().default(true),
});
export type Settings = z.infer<typeof settingsSchema>;

export type RecordMode = 'game' | 'app';
export interface Check {
  readonly id: string;
  readonly name: string;
  readonly state: 'ok' | 'warn' | 'bad';
  readonly text: string;
  readonly fix?: string;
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
  | 'cut'
  | 'note'
  | 'critic'
  | 'render'
  | 'publish'
  | 'chat'
  | 'ideas';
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
  readonly origin: string | null;
  /** Bytes of editing files that were removed and not made again; 0 is none. */
  readonly freed: number;
}
export interface FlightView extends FlightSummary {
  readonly folder: string;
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
  readonly revision: string;
  readonly proposal: Proposal | null;
  readonly critique: Critique | null;
  /** What Claude offers for each step, to choose from. */
  readonly ideas: Ideas;
  readonly films: readonly {
    readonly file: string;
    readonly bytes: number;
    readonly at: number;
    readonly current: boolean;
  }[];
  readonly spent: Spent;
}
export interface Spent {
  readonly requests: number;
  readonly tokens: number;
  readonly cost: number;
  readonly rows: readonly SpentRow[];
}
export interface Kit {
  readonly pieces: readonly CopyPiece[];
  readonly index: string;
  readonly problems: string;
}
export interface AppState {
  readonly version: string;
  readonly settings: Settings;
  readonly tools: readonly Check[];
  readonly recording: Recording | null;
  readonly jobs: readonly Job[];
  readonly mock: boolean;
  readonly director: DirectorView | null;
  /** Claude's shot plan for the next recording. */
  readonly plan: NextPlan | null;
  /** The plans to choose from. */
  readonly plans: readonly PlanOffer[];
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
/** What the recording page needs, and all a paired phone or tablet gets to see. */
export interface LiveState {
  /** The PC's clock: another device's may be minutes off. */
  readonly now: number;
  readonly recording: Recording | null;
  readonly director: DirectorView | null;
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
