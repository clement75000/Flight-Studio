import { z } from 'zod';
import { detectPhases, type PhaseSpan, type Sample } from './telemetry';

export const momentSchema = z.object({
  id: z.string(),
  /** The take it was recorded in, and seconds into that take's video. */
  seg: z.string(),
  t0: z.number(),
  t1: z.number(),
  kind: z.enum(['flight', 'camera', 'mark', 'app', 'speech', 'problem']),
  title: z.string(),
  detail: z.string().default(''),
  /** A shot the pilot set up and played to its end: the cut must keep it whole. */
  must: z.boolean().default(false),
  /** The id the edit engine knows a best take by. */
  takeId: z.string().optional(),
});
export type Moment = z.infer<typeof momentSchema>;

/** The start times written for every take, epoch milliseconds (the sim-session format). */
export const markSchema = z.object({
  step: z.string(),
  startMs: z.number(),
  endMs: z.number().nullish(),
  gameStartMs: z.number().nullish(),
  audioStartMs: z.number().nullish(),
  appStartMs: z.number().nullish(),
});
export type TakeMark = z.infer<typeof markSchema>;

/** Seconds to add to a take's log time to get the time in its video. */
export const shiftOf = (m: TakeMark): number =>
  m.gameStartMs ? (m.startMs - m.gameStartMs) / 1000 : 0;

export const shotSchema = z.object({
  take: z.string().optional(),
  t0: z.number(),
  t1: z.number(),
  keep: z.string().optional(),
  what: z.string().default('Camera'),
  kind: z.string().optional(),
  ended: z.string().optional(),
  alt: z.number().nullish(),
});
export type ShotRow = z.infer<typeof shotSchema>;

export const inputSchema = z.looseObject({
  t: z.number(),
  kind: z.string(),
  control: z.string().optional(),
  type: z.string().optional(),
  status: z.union([z.string(), z.number()]).optional(),
  ias: z.number().optional(),
  alt: z.number().optional(),
});
export type InputRow = z.infer<typeof inputSchema>;

export interface TakeEvidence {
  readonly mark: TakeMark;
  /** Seconds of video. */
  readonly duration: number;
  readonly samples: readonly Sample[];
  readonly shots: readonly ShotRow[];
  readonly inputs: readonly InputRow[];
  /** Moments the pilot marked, epoch milliseconds. */
  readonly pilotMarks: readonly number[];
  readonly freezes: readonly { readonly at: number; readonly ms: number }[];
  readonly speech: readonly { readonly from: number; readonly to: number; readonly text: string }[];
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Everything worth knowing about one take, in the order it happened. Computed, never guessed. */
export function momentsOf(e: TakeEvidence): Moment[] {
  const seg = e.mark.step;
  const zero = e.mark.gameStartMs ?? e.mark.startMs;
  const shift = shiftOf(e.mark);
  const out: Omit<Moment, 'id'>[] = [];
  const add = (
    t0: number,
    t1: number,
    kind: Moment['kind'],
    title: string,
    detail = '',
    more: Partial<Moment> = {},
  ) => {
    const a = Math.max(0, Math.min(t0, e.duration));
    const b = Math.max(a, Math.min(t1, e.duration));
    if (b <= 0 || a >= e.duration) return;
    out.push({ seg, t0: round(a), t1: round(b), kind, title, detail, must: false, ...more });
  };
  const sec = (at: number) => (at - zero) / 1000;

  flightEvents(e.samples).forEach((f) => {
    add(sec(f.at) - f.before, sec(f.at) + f.after, 'flight', f.title, f.detail);
  });
  if (e.samples.length === 0)
    milestones(e.inputs).forEach((m) => {
      add(m.t + shift - 4, m.t + shift + 8, 'flight', m.title, m.detail);
    });

  for (const s of e.shots) {
    if (s.keep === 'follow') continue;
    const must = s.keep === 'must';
    add(
      s.t0 + shift,
      s.t1 + shift,
      'camera',
      s.what,
      must ? 'Played to the end' : s.ended ? `Ended: ${s.ended}` : '',
      {
        must,
        ...(must ? { takeId: `${seg}@${s.t0}` } : {}),
      },
    );
  }
  for (const at of e.pilotMarks)
    add(sec(at) - 10, sec(at) + 6, 'mark', 'Marked by you', 'You asked to keep this moment');
  for (const r of e.inputs)
    if (
      r.kind === 'http-error' ||
      (r.kind === 'command' && (r.status === 'failed' || r.status === 'rejected'))
    )
      add(r.t + shift - 2, r.t + shift + 4, 'problem', 'The app reported a failure', r.type ?? '');
  for (const f of e.freezes)
    if (f.ms >= 700)
      add(
        f.at,
        f.at + f.ms / 1000,
        'problem',
        'The picture froze',
        `${(f.ms / 1000).toFixed(1)} s`,
      );
  for (const l of e.speech) add(l.from, l.to, 'speech', l.text);
  return out
    .sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1)
    .map((m, i) => ({ ...m, id: `${seg}-${i + 1}` }));
}

interface FlightEvent {
  readonly at: number;
  readonly before: number;
  readonly after: number;
  readonly title: string;
  readonly detail: string;
}

function flightEvents(samples: readonly Sample[]): FlightEvent[] {
  const out: FlightEvent[] = [];
  const push = (s: Sample, before: number, after: number, title: string, detail = '') => {
    out.push({ at: s.at, before, after, title, detail });
  };
  const kt = (s: Sample) => `${Math.round(s.ias)} kt`;
  const ft = (s: Sample) => `${Math.round(s.alt).toLocaleString('en-US')} ft`;
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i - 1];
    const s = samples[i];
    if (!p || !s) continue;
    if (s.engines > p.engines) push(s, 4, 10, `Engine ${s.engines} running`);
    if (s.engines < p.engines && s.onGround)
      push(s, 4, 8, s.engines === 0 ? 'Engines off' : 'Engine shut down');
    if (p.brake && !s.brake && s.onGround) push(s, 3, 12, 'Parking brake released');
    if (!p.brake && s.brake && s.onGround) push(s, 8, 5, 'Parking brake set');
    if (p.onGround && !s.onGround) push(s, 25, 20, 'Rotation', kt(s));
    if (!p.onGround && s.onGround) {
      // The wheels take the load within a sample: the hardest sink just before is the landing rate.
      const rate = Math.min(...samples.slice(Math.max(0, i - 3), i).map((x) => x.vs));
      push(s, 25, 20, 'Touchdown', `${Math.abs(Math.round(rate))} ft/min at ${kt(s)}`);
    }
    if (p.gear !== s.gear && !s.onGround)
      push(s, 3, 8, s.gear ? 'Gear down' : 'Gear up', `${kt(s)}, ${ft(s)}`);
    if (p.autopilot !== s.autopilot && !s.onGround)
      push(s, 3, 6, s.autopilot ? 'Autopilot on' : 'Autopilot off', ft(s));
    if (Math.abs(s.bank) >= 25 && Math.abs(p.bank) < 25 && !s.onGround)
      push(s, 4, 12, 'Steep turn', `${Math.round(Math.abs(s.bank))}° of bank`);
  }
  for (const span of detectPhases(samples)) {
    const s = samples.find((x) => x.at >= span.from);
    if (s && (span.phase === 'Cruise' || span.phase === 'Descent'))
      push(s, 5, 10, span.phase === 'Cruise' ? 'Top of climb' : 'Start of descent', ft(s));
  }
  return out;
}

/** A sim-session recording has no telemetry file, but its log notes the flight's turning points. */
function milestones(rows: readonly InputRow[]): { t: number; title: string; detail: string }[] {
  const out: { t: number; title: string; detail: string }[] = [];
  for (const r of rows) {
    if (r.kind !== 'milestone') continue;
    const detail = [
      r.ias === undefined ? '' : `${Math.round(r.ias)} kt`,
      r.alt === undefined ? '' : `${Math.round(r.alt)} ft`,
    ]
      .filter(Boolean)
      .join(', ');
    const say = (title: string) => {
      out.push({ t: r.t, title, detail });
    };
    if (r['airborne'] === true) say('Rotation');
    if (r['airborne'] === false) say('Touchdown');
    if (r['ap1'] === true) say('Autopilot on');
    if (r['ap1'] === false) say('Autopilot off');
    if (typeof r['engines'] === 'number')
      say(
        r['engines'] === 0
          ? 'Engines off'
          : `${r['engines']} engine${r['engines'] > 1 ? 's' : ''} running`,
      );
    if (r['brake'] === false && (r.ias ?? 0) < 40) say('Parking brake released');
    if (r['brake'] === true && (r.ias ?? 0) < 40) say('Parking brake set');
  }
  return out;
}

export interface ProfilePoint {
  readonly seg: string;
  readonly t: number;
  readonly alt: number;
}

/** The altitude under the timeline: at most `max` points, from telemetry or the log's readings. */
export function profileOf(e: TakeEvidence, max = 600): ProfilePoint[] {
  const seg = e.mark.step;
  const zero = e.mark.gameStartMs ?? e.mark.startMs;
  const shift = shiftOf(e.mark);
  const points = e.samples.length
    ? e.samples.map((s) => ({ t: (s.at - zero) / 1000, alt: s.alt }))
    : [
        ...e.inputs
          .filter((r) => r.kind === 'milestone' && r.alt !== undefined)
          .map((r) => ({ t: r.t + shift, alt: r.alt ?? 0 })),
        ...e.shots
          .filter((s) => typeof s.alt === 'number')
          .map((s) => ({ t: s.t0 + shift, alt: s.alt ?? 0 })),
      ].sort((a, b) => a.t - b.t);
  const step = Math.max(1, Math.ceil(points.length / max));
  return points
    .filter((p, i) => p.t >= 0 && p.t <= e.duration && (i % step === 0 || i === points.length - 1))
    .map((p) => ({ seg, t: round(p.t), alt: Math.round(p.alt) }));
}

/** Phases as spans of a take's video. */
export const phasesInTake = (
  e: TakeEvidence,
): { seg: string; phase: PhaseSpan['phase']; t0: number; t1: number }[] => {
  const zero = e.mark.gameStartMs ?? e.mark.startMs;
  return detectPhases(e.samples)
    .map((p) => ({
      seg: e.mark.step,
      phase: p.phase,
      t0: Math.max(0, round((p.from - zero) / 1000)),
      t1: Math.min(e.duration, round((p.to - zero) / 1000)),
    }))
    .filter((p) => p.t1 > p.t0);
};
