import { z } from 'zod';

/** One second of flight. `at` is epoch milliseconds, so every recording can be lined up. */
export const sampleSchema = z.object({
  at: z.number(),
  lat: z.number(),
  lon: z.number(),
  /** Feet above sea level, and above the ground. */
  alt: z.number(),
  agl: z.number(),
  /** Knots; vertical speed in feet per minute. */
  ias: z.number(),
  gs: z.number(),
  vs: z.number(),
  heading: z.number(),
  pitch: z.number(),
  bank: z.number(),
  onGround: z.boolean(),
  brake: z.boolean(),
  engines: z.number(),
  autopilot: z.boolean(),
  gear: z.boolean(),
  flaps: z.number(),
});
export type Sample = z.infer<typeof sampleSchema>;

export const PHASES = [
  'Gate',
  'Taxi',
  'Takeoff',
  'Climb',
  'Cruise',
  'Descent',
  'Approach',
  'Landing',
  'Taxi in',
  'Parked',
] as const;
export type Phase = (typeof PHASES)[number];
export interface PhaseSpan {
  readonly phase: Phase;
  /** Epoch milliseconds. */
  readonly from: number;
  readonly to: number;
}

const LEVEL_FPM = 400;

/**
 * The flight's phases, from its telemetry. Ground phases follow the wheels and the brake; in the air
 * the climb ends and the descent starts at the band around the highest level flown.
 */
export function detectPhases(samples: readonly Sample[]): PhaseSpan[] {
  if (samples.length === 0) return [];
  const firstAir = samples.findIndex((s) => !s.onGround);
  const lastAir = samples.findLastIndex((s) => !s.onGround);
  const flew = firstAir >= 0;
  const top = flew ? Math.max(...samples.slice(firstAir, lastAir + 1).map((s) => s.alt)) : 0;
  const base = flew ? (samples[firstAir]?.alt ?? 0) : 0;
  // Within 3 % of the height gained (at least 300 ft) of the top counts as the cruise level.
  const band = top - Math.max(300, (top - base) * 0.03);
  const firstTop = flew ? samples.findIndex((s, i) => i >= firstAir && s.alt >= band) : -1;
  const lastTop = flew ? samples.findLastIndex((s, i) => i <= lastAir && s.alt >= band) : -1;
  const at = (i: number) => samples[i]?.at ?? 0;
  // A short hop that never levels off has no cruise worth naming.
  const cruise = flew && at(lastTop) - at(firstTop) > 60_000;
  const liftOff = at(firstAir);
  const touchdown = at(lastAir);

  const phaseOf = (s: Sample, i: number): Phase => {
    if (!flew || i < firstAir) {
      if (flew && liftOff - s.at < 90_000 && s.gs > 35) return 'Takeoff';
      return s.gs > 2 || (!s.brake && samples.slice(0, i).some((p) => p.gs > 2)) ? 'Taxi' : 'Gate';
    }
    if (i > lastAir) {
      if (s.gs > 35 && s.at - touchdown < 90_000) return 'Landing';
      return s.gs > 2 || !s.brake ? 'Taxi in' : 'Parked';
    }
    if (s.at - liftOff < 180_000 && s.agl < 1500 && i < firstTop) return 'Takeoff';
    if (i >= lastTop && s.agl < 200) return 'Landing';
    if (i >= lastTop && s.agl < 3000) return 'Approach';
    if (i < firstTop) return 'Climb';
    if (i > lastTop) return 'Descent';
    return cruise ? 'Cruise' : 'Climb';
  };

  const spans: { phase: Phase; from: number; to: number }[] = [];
  samples.forEach((s, i) => {
    let phase = phaseOf(s, i);
    const last = spans.at(-1);
    // Phases only go forward: a brake set at a hold-short is still the taxi.
    if (last && PHASES.indexOf(phase) < PHASES.indexOf(last.phase)) phase = last.phase;
    if (last?.phase === phase) last.to = s.at;
    else {
      if (last) last.to = s.at;
      spans.push({ phase, from: s.at, to: s.at });
    }
  });
  return spans;
}

/** What to call the present moment while recording: no knowledge of what comes next. */
export function phaseNow(s: Sample, hasFlown: boolean): Phase {
  if (s.onGround) {
    if (s.gs > 40) return hasFlown ? 'Landing' : 'Takeoff';
    if (s.gs > 2) return hasFlown ? 'Taxi in' : 'Taxi';
    return hasFlown ? 'Parked' : 'Gate';
  }
  if (s.vs < -LEVEL_FPM) return s.agl < 3000 ? 'Approach' : 'Descent';
  if (s.vs > LEVEL_FPM) return s.agl < 1500 ? 'Takeoff' : 'Climb';
  return s.agl < 3000 && hasFlown ? 'Approach' : 'Cruise';
}
