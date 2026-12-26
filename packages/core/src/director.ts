import { z } from 'zod';
import { PHASES, phaseNow, type Phase, type Sample } from './telemetry';

/** Moves the camera while the pilot flies, through Shot Director. It never touches a flight control. */
export const DIRECTOR_MODES = ['off', 'suggest', 'auto'] as const;
export type DirectorMode = (typeof DIRECTOR_MODES)[number];

/** A camera move of Shot Director's library: what is needed to choose it, not how it is drawn. */
export interface Move {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly seconds: number;
  readonly tags: readonly string[];
  readonly when: {
    readonly onGround?: boolean | undefined;
    readonly minGroundSpeedKt?: number | undefined;
    readonly maxGroundSpeedKt?: number | undefined;
    readonly aircraft?: readonly string[] | undefined;
  };
}

/** The part of Shot Director's status the director follows. */
export const cameraStatusSchema = z.object({
  aircraft: z
    .object({ model: z.string().default(''), wingspanM: z.number().default(0) })
    .nullable()
    .default(null),
  camera: z.object({
    state: z.number(),
    view: z.string().nullable().default(null),
    index: z.number().default(0),
  }),
  playing: z
    .object({
      takeId: z.string(),
      title: z.string().default(''),
      elapsedSec: z.number(),
      durationSec: z.number(),
    })
    .nullable()
    .default(null),
  last: z
    .object({ seq: z.number(), takeId: z.string(), reason: z.string() })
    .nullable()
    .default(null),
});
export type CameraStatus = z.infer<typeof cameraStatusSchema>;

export const beatSchema = z.object({
  phase: z.enum(PHASES),
  move: z.string(),
  why: z.string(),
  /** The move's name, for the page. */
  title: z.string().default(''),
});
export const shotPlanSchema = z.object({ say: z.string(), beats: z.array(beatSchema).max(40) });
export type ShotPlan = z.infer<typeof shotPlanSchema>;
/** One of the plans Claude offers before the flight. */
export const planOfferSchema = shotPlanSchema.extend({ title: z.string() });
export type PlanOffer = z.infer<typeof planOfferSchema>;

// The limits ------------------------------------------------------------------------------------
/** Auto plays nothing in the air below this height over the ground, in feet. */
export const AUTO_FLOOR = 1500;
/** After the pilot picks a view, Auto leaves the camera alone this long. */
export const QUIET_MS = 120_000;
const LONGEST = 45; // seconds: a walk-round of a minute and a half is the pilot's own choice
const STALE_MS = 4000;
const ANSWER_MS = 5000;
const SETTLE_MS = 3000; // the view given back after a shot may read as another one at first
const FIRST_MS = 15_000;
const REFUSED_MS = 20_000;
/** Seconds between two shots of Auto: close together when a lot happens, far apart in the cruise. */
const GAP: Record<Phase, number> = {
  Gate: 45,
  Taxi: 60,
  Takeoff: 60,
  Climb: 90,
  Cruise: 300,
  Descent: 120,
  Approach: 90,
  Landing: 60,
  'Taxi in': 60,
  Parked: 45,
};

/** Why Auto may not move the camera now, or null when it may. `seconds` is what is left to play. */
export function autoHolds(s: Sample, seconds = 0): string | null {
  if (s.onGround)
    return s.brake && s.gs < 1 ? null : 'On the ground it waits for the parking brake.';
  if (s.agl < AUTO_FLOOR) return 'It waits until you are above 1,500 ft.';
  if (!s.autopilot) return 'It waits for the autopilot.';
  if (Math.abs(s.bank) > 35) return 'It waits for the turn to end.';
  // A descent must not carry the shot through the floor.
  if (s.agl + (Math.min(0, s.vs) / 60) * seconds < AUTO_FLOOR)
    return 'It is too close to landing for another shot.';
  return null;
}

/** Where a move can be offered at all: never on the takeoff roll, just after it, or on short final. */
type Place = 'parked' | 'taxi' | 'air';
function placeOf(s: Sample): Place | null {
  if (s.onGround) return s.gs < 1 ? 'parked' : s.gs <= 30 ? 'taxi' : null;
  return s.agl >= AUTO_FLOOR ? 'air' : null;
}
const placeOfPhase = (p: Phase): Place | null => {
  switch (p) {
    case 'Gate':
    case 'Parked':
      return 'parked';
    case 'Taxi':
    case 'Taxi in':
      return 'taxi';
    case 'Climb':
    case 'Cruise':
    case 'Descent':
    case 'Approach':
      return 'air';
    case 'Takeoff':
    case 'Landing':
      return null;
  }
};
function suits(m: Move, place: Place): boolean {
  const { onGround, minGroundSpeedKt: min = 0, maxGroundSpeedKt: max = Infinity } = m.when;
  if (m.seconds > LONGEST) return false;
  switch (place) {
    case 'parked':
      return onGround === true && min === 0 && max <= 30;
    case 'taxi':
      return (
        onGround === true &&
        max > 2 &&
        min <= 15 &&
        // One without any speed is made for the runway.
        (min > 0 || max <= 30) &&
        !m.tags.includes('takeoff')
      );
    case 'air':
      return onGround === false;
  }
}
/** The moves that fit a phase, for planning before the flight. */
export const movesFor = (moves: readonly Move[], phase: Phase): Move[] => {
  const place = placeOfPhase(phase);
  return place ? moves.filter((m) => suits(m, place)) : [];
};

/** Whether this move can be played on this aircraft, as it moves now. */
export function fits(m: Move, s: Sample, aircraft: CameraStatus['aircraft']): boolean {
  const place = placeOf(s);
  if (!place || !suits(m, place)) return false;
  const w = m.when;
  if (s.gs < (w.minGroundSpeedKt ?? 0) || s.gs > (w.maxGroundSpeedKt ?? Infinity)) return false;
  return !w.aircraft || (aircraft !== null && w.aircraft.includes(aircraft.model));
}

const hash = (t: string) => {
  let h = 2166136261;
  for (const c of t) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 16777619);
  return (h >>> 0) / 2 ** 32;
};
const PHASE_TAG: Partial<Record<Phase, string>> = { Climb: 'climb', Approach: 'approach' };

export interface Offer {
  readonly id: string;
  readonly title: string;
  readonly seconds: number;
  readonly why: string;
  /** From Claude's plan, not from the rules. */
  readonly planned: boolean;
}

/** The next shot: the plan's for this phase first, then the one that differs most from those before. */
export function chooseMove(o: {
  moves: readonly Move[];
  plan: ShotPlan | null;
  sample: Sample;
  phase: Phase;
  aircraft: CameraStatus['aircraft'];
  played: readonly string[];
  skipped: readonly string[];
  seed: number;
}): Offer | null {
  const all = o.moves.filter((m) => fits(m, o.sample, o.aircraft));
  const fresh = all.filter((m) => !o.skipped.includes(m.id));
  const can = fresh.length ? fresh : all;
  const offer = (m: Move, why: string, planned: boolean): Offer => ({
    id: m.id,
    title: m.title,
    seconds: m.seconds,
    why,
    planned,
  });
  for (const b of o.plan?.beats ?? []) {
    const m = b.phase === o.phase && !o.played.includes(b.move) && can.find((x) => x.id === b.move);
    if (m) return offer(m, b.why, true);
  }
  const last = o.moves.find((m) => m.id === o.played.at(-1));
  const score = (m: Move) => {
    let n = hash(`${m.id}${o.seed}`) * 3;
    n -= o.played.filter((id) => id === m.id).length * 10;
    n -= last
      ? m.tags.filter((t) => t !== 'air' && t !== 'ground' && last.tags.includes(t)).length
      : 0;
    const tag = PHASE_TAG[o.phase];
    if (tag && m.tags.includes(tag)) n += 4;
    if (/gear|wheel/.test(m.id) && !o.sample.gear) n -= 20;
    if (/propeller/.test(m.id) && (o.aircraft?.wingspanM ?? 0) > 20) n -= 20;
    return n;
  };
  const best = can.map((m) => ({ m, n: score(m) })).sort((a, b) => b.n - a.n)[0];
  return best && best.n > -15 ? offer(best.m, best.m.description, false) : null;
}

/** How many shots there are to choose from while flying: as many as can be read at a glance. */
const CHOICES = 3;
/** Other shots beside the first: those still good stay in their place, so no key moves under a finger. */
function chooseOthers(
  first: Offer | null,
  now: readonly Offer[],
  o: Parameters<typeof chooseMove>[0],
): Offer[] {
  if (!first) return [];
  const list = now.filter((x) => {
    const m = o.moves.find((y) => y.id === x.id);
    return x.id !== first.id && m !== undefined && fits(m, o.sample, o.aircraft);
  });
  while (list.length < CHOICES - 1) {
    const taken = [first, ...list].map((x) => x.id);
    const next = chooseMove({ ...o, moves: o.moves.filter((m) => !taken.includes(m.id)) });
    if (!next) break;
    list.push(next);
  }
  return list;
}

// The director ------------------------------------------------------------------------------------
export interface DirectorMemory {
  readonly mode: DirectorMode;
  readonly seed: number;
  readonly flown: boolean;
  readonly played: readonly string[];
  readonly skipped: readonly string[];
  readonly offer: Offer | null;
  /** Beside the offer, when the pilot chooses. */
  readonly others: readonly Offer[];
  /** The shot asked for or playing. `by` someone else: played from Shot Director's own panel. */
  readonly shot: {
    readonly id: string;
    readonly by: 'auto' | 'pilot' | 'panel';
    readonly at: number;
    readonly seen: boolean;
    /** When Stop was last sent for it. */
    readonly stopped: number;
  } | null;
  readonly lastEnd: number;
  readonly quietUntil: number;
  readonly view: string | null;
  readonly settled: number;
}
export const startDirector = (
  mode: DirectorMode,
  now: number,
  flown = false,
  pace = 1,
): DirectorMemory => ({
  mode,
  seed: now,
  flown,
  played: [],
  skipped: [],
  offer: null,
  others: [],
  shot: null,
  lastEnd: now + FIRST_MS * pace,
  quietUntil: 0,
  view: null,
  settled: now,
});

export interface DirectorInput {
  readonly now: number;
  readonly sample: Sample | null;
  readonly status: CameraStatus | null;
  /** When the status came. */
  readonly statusAt: number;
  readonly moves: readonly Move[];
  readonly plan: ShotPlan | null;
  /** 1 in a real flight; smaller to run through a practice one. */
  readonly pace?: number;
}
export type Order =
  | { readonly do: 'play'; readonly id: string; readonly by: 'auto' | 'pilot' }
  | { readonly do: 'stop' };
export interface DirectorView {
  readonly mode: DirectorMode;
  /** Shot Director answers. */
  readonly linked: boolean;
  readonly playing: {
    readonly title: string;
    readonly left: number;
    readonly by: 'auto' | 'pilot' | 'panel';
  } | null;
  readonly offer: Offer | null;
  /** More shots to choose from. Auto has none: it plays its offer by itself. */
  readonly others: readonly Offer[];
  /** Epoch milliseconds when Auto plays its offer; null while something holds it back. */
  readonly next: number | null;
  /** Why nothing happens, in words for the pilot. */
  readonly text: string;
}
interface Step {
  readonly memory: DirectorMemory;
  readonly orders: readonly Order[];
  readonly view: DirectorView;
}

const viewOf = (c: CameraStatus['camera']) => `${c.state}/${c.view ?? ''}/${c.index}`;

/** One look at the flight and the camera: what to remember, what to do, and what to show. */
export function direct(was: DirectorMemory, i: DirectorInput): Step {
  const { now } = i;
  const pace = i.pace ?? 1;
  const m = { ...was };
  const orders: Order[] = [];
  const sample = i.sample && now - i.sample.at < STALE_MS ? i.sample : null;
  const status = i.status && now - i.statusAt < ANSWER_MS ? i.status : null;
  if (sample) m.flown ||= !sample.onGround;
  const show = (text: string, more: Partial<DirectorView> = {}): Step => ({
    memory: m,
    orders,
    view: {
      mode: m.mode,
      linked: status !== null,
      playing: null,
      offer: m.offer,
      others: m.offer && m.mode === 'suggest' ? m.others : [],
      next: null,
      text,
      ...more,
    },
  });

  // Without fresh numbers nothing new starts, and a shot of Auto is ended while that can still be asked.
  if (!status) {
    m.offer = null;
    if (m.shot?.by === 'auto' && now - m.shot.stopped > 1000) {
      m.shot = { ...m.shot, stopped: now };
      orders.push({ do: 'stop' });
    }
    return show('Shot Director is not answering. Load a flight with the add-on installed.');
  }

  const playing = status.playing;
  if (playing) {
    if (m.shot?.id !== playing.takeId)
      m.shot = { id: playing.takeId, by: 'panel', at: now, seen: true, stopped: 0 };
    else if (!m.shot.seen) m.shot = { ...m.shot, seen: true };
    const left = Math.max(0, playing.durationSec - playing.elapsedSec);
    const unsafe = m.shot.by === 'auto' && (sample ? autoHolds(sample) !== null : true);
    if (unsafe && now - m.shot.stopped > 1000) {
      m.shot = { ...m.shot, stopped: now };
      orders.push({ do: 'stop' });
    }
    m.offer = null;
    return show(unsafe ? 'Giving the view back.' : '', {
      playing: { title: playing.title || playing.takeId, left, by: m.shot.by },
    });
  }
  if (m.shot) {
    if (m.shot.seen) {
      m.played = [...m.played, m.shot.id];
      m.lastEnd = now;
      m.settled = now + SETTLE_MS;
      // The pilot took the camera: by a view key, or with a shot of their own.
      if (status.last?.reason === 'viewPicked' || m.shot.by === 'panel')
        m.quietUntil = now + QUIET_MS * pace;
      m.shot = null;
      m.view = null;
    } else if (now - m.shot.at < ANSWER_MS) return show('Starting the shot.');
    else {
      // Refused, perhaps because a menu is open: another one, but not at once.
      m.skipped = [...m.skipped, m.shot.id].slice(-12);
      m.quietUntil = Math.max(m.quietUntil, now + REFUSED_MS * pace);
      m.shot = null;
    }
  }
  const view = viewOf(status.camera);
  if (now >= m.settled) {
    if (m.view !== null && m.view !== view) m.quietUntil = now + QUIET_MS * pace;
    m.view = view;
  }

  if (m.mode === 'off') {
    m.offer = null;
    return show('');
  }
  if (!sample) {
    m.offer = null;
    return show('The simulator sends no flight data.');
  }
  const phase = phaseNow(sample, m.flown);
  const from = {
    moves: i.moves,
    plan: i.plan,
    sample,
    phase,
    aircraft: status.aircraft,
    played: m.played,
    skipped: m.skipped,
    seed: m.seed,
  };
  const offered = i.moves.find((x) => x.id === m.offer?.id);
  if (!offered || !fits(offered, sample, status.aircraft)) m.offer = chooseMove(from);
  m.others = m.mode === 'suggest' ? chooseOthers(m.offer, m.others, from) : [];
  if (m.mode === 'suggest')
    return show(m.offer ? '' : 'Nothing to film right now. Fly on, a shot will come.');

  const holds = autoHolds(sample, m.offer?.seconds ?? 0);
  if (holds) return show(holds);
  if (!m.offer) return show('Nothing to film right now. Fly on, a shot will come.');
  const due = Math.max(m.quietUntil, m.lastEnd + (m.played.length ? GAP[phase] * 1000 * pace : 0));
  if (now < due)
    return show(m.quietUntil > now ? 'The camera is yours for a while.' : '', {
      next: due,
    });
  orders.push({ do: 'play', id: m.offer.id, by: 'auto' });
  m.shot = { id: m.offer.id, by: 'auto', at: now, seen: false, stopped: 0 };
  m.offer = null;
  return show('Starting the shot.');
}

/** The pilot presses Play on a shot that is offered: the first, or the one named. */
export function playOffer(
  m: DirectorMemory,
  now: number,
  id = m.offer?.id,
): { memory: DirectorMemory; order: Order } | null {
  if (!m.offer || !id || m.shot || ![m.offer, ...m.others].some((o) => o.id === id)) return null;
  return {
    memory: {
      ...m,
      offer: null,
      others: [],
      shot: { id, by: 'pilot', at: now, seen: false, stopped: 0 },
    },
    order: { do: 'play', id, by: 'pilot' },
  };
}
/** Other shots instead of these. When every one was turned down, they may come back. */
export const anotherOffer = (m: DirectorMemory): DirectorMemory =>
  m.offer
    ? {
        ...m,
        offer: null,
        others: [],
        skipped: [...m.skipped, ...[m.offer, ...m.others].map((o) => o.id)].slice(-12),
      }
    : m;
/** The pilot wants the view, now, and to be left alone for a while. */
export const giveBack = (m: DirectorMemory, now: number, pace = 1): DirectorMemory => ({
  ...m,
  quietUntil: now + QUIET_MS * pace,
});
