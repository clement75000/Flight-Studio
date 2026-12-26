import { describe, expect, it } from 'vitest';
import {
  anotherOffer,
  autoHolds,
  chooseMove,
  direct,
  fits,
  giveBack,
  movesFor,
  playOffer,
  QUIET_MS,
  startDirector,
  type CameraStatus,
  type DirectorInput,
  type DirectorMemory,
  type DirectorMode,
  type Move,
  type Order,
  type ShotPlan,
} from './director';
import type { Sample } from './telemetry';
import { sampleFlight } from './testing';

const move = (id: string, when: Move['when'], more: Partial<Move> = {}): Move => ({
  id,
  title: id,
  description: `About ${id}`,
  seconds: 14,
  tags: [],
  when,
  ...more,
});
const MOVES = [
  move('gate-orbit', { onGround: true, maxGroundSpeedKt: 2 }),
  move('nose-gear', { onGround: true, maxGroundSpeedKt: 30 }),
  move('walk-around', { onGround: true, maxGroundSpeedKt: 2 }, { seconds: 85 }),
  move('taxi-roadside', { onGround: true, minGroundSpeedKt: 6, maxGroundSpeedKt: 30 }),
  move('takeoff-chase', { onGround: true, minGroundSpeedKt: 30 }, { tags: ['takeoff'] }),
  move('side-arc', { onGround: false }),
  move('high-orbit', { onGround: false }),
  move('main-gear', { onGround: false }),
  move('skyhawk-tour', { onGround: false, aircraft: ['C172'] }),
];
const base = sampleFlight()[0];
const s = (o: Partial<Sample>): Sample => {
  if (!base) throw new Error('no sample');
  return { ...base, ...o };
};
const PARKED = s({ onGround: true, gs: 0, brake: true });
const CRUISE = s({
  onGround: false,
  alt: 9000,
  agl: 8700,
  gs: 220,
  vs: 0,
  autopilot: true,
  gear: false,
});
const status = (o: Partial<CameraStatus> = {}): CameraStatus => ({
  aircraft: { model: 'A20N', wingspanM: 35.8 },
  camera: { state: 2, view: 'pilot', index: 1 },
  playing: null,
  last: null,
  ...o,
});
const playing = (takeId: string) => ({ takeId, title: takeId, elapsedSec: 4, durationSec: 14 });

/** Runs the director on a pretend clock, with a pretend Shot Director that plays what it is told. */
class Rig {
  now = 1_000_000;
  sample: Sample = CRUISE;
  status: CameraStatus | null = status();
  plan: ShotPlan | null = null;
  orders: Order[] = [];
  obeys = true;
  memory: DirectorMemory;
  constructor(mode: DirectorMode) {
    this.memory = startDirector(mode, this.now);
  }
  private ends = Infinity;
  private seq = 0;
  step(seconds = 1) {
    let view = this.look();
    for (let i = 1; i < seconds; i++) view = this.look();
    return view;
  }
  private look() {
    this.now += 1000;
    if (this.status?.playing && this.now >= this.ends) this.end('finished');
    const input: DirectorInput = {
      now: this.now,
      sample: { ...this.sample, at: this.now },
      status: this.status,
      statusAt: this.now,
      moves: MOVES,
      plan: this.plan,
    };
    const r = direct(this.memory, input);
    this.memory = r.memory;
    for (const o of r.orders) this.take(o);
    return r.view;
  }
  take(o: Order) {
    this.orders.push(o);
    if (!this.status || !this.obeys) return;
    if (o.do === 'stop') this.end('stopped');
    else {
      this.status = { ...this.status, playing: playing(o.id) };
      this.ends = this.now + 14_000;
    }
  }
  end(reason: string) {
    if (!this.status) return;
    const takeId = this.status.playing?.takeId ?? '';
    this.status = { ...this.status, playing: null, last: { seq: ++this.seq, takeId, reason } };
  }
  get plays() {
    return this.orders.flatMap((o) => (o.do === 'play' ? [o.id] : []));
  }
}

describe('what Auto may do', () => {
  it.each([
    ['parked with the brake set', {}, PARKED, true],
    ['parked without the brake', { brake: false }, PARKED, false],
    ['taxiing', { gs: 12, brake: false }, PARKED, false],
    ['on the takeoff roll', { gs: 90, brake: false }, PARKED, false],
    ['rolling with the brake on', { gs: 5 }, PARKED, false],
    ['in the cruise on autopilot', {}, CRUISE, true],
    ['flown by hand', { autopilot: false }, CRUISE, false],
    ['just after takeoff', { agl: 800, vs: 2500 }, CRUISE, false],
    ['on short final', { agl: 700, vs: -700 }, CRUISE, false],
    ['in a steep turn', { bank: -40 }, CRUISE, false],
  ] as const)('%s', (_name, change, from, may) => {
    expect(autoHolds({ ...from, ...change }) === null).toBe(may);
  });
  it('starts no shot that would still play below the floor', () => {
    const descending = { ...CRUISE, agl: 1700, vs: -1200 };
    expect(autoHolds(descending, 5)).toBeNull();
    expect(autoHolds(descending, 14)).toMatch(/close to landing/);
  });
  it('never orders a shot outside its limits, over a whole flight', () => {
    const rig = new Rig('auto');
    const at: Sample[] = [];
    for (const sample of sampleFlight()) {
      rig.sample = sample;
      const before = rig.plays.length;
      rig.step(0);
      if (rig.plays.length > before) at.push(sample);
      // A shot still on when the limits are left is ended at the next look.
      if (rig.status?.playing) expect(autoHolds(sample)).toBeNull();
    }
    expect(at.length).toBeGreaterThan(3);
    for (const x of at) expect(autoHolds(x)).toBeNull();
    expect(new Set(rig.plays).size).toBeGreaterThan(2);
  });
});

describe('Auto', () => {
  it('ends its shot when the autopilot goes off, and asks again until it has', () => {
    const rig = new Rig('auto');
    rig.step(20);
    expect(rig.status?.playing).not.toBeNull();
    rig.sample = { ...CRUISE, autopilot: false };
    rig.obeys = false;
    expect(rig.step(3).text).toBe('Giving the view back.');
    expect(rig.orders.filter((o) => o.do === 'stop').length).toBeGreaterThan(1);
  });
  it('leaves the shots of others alone', () => {
    const rig = new Rig('auto');
    rig.sample = { ...CRUISE, autopilot: false };
    rig.status = status({ playing: playing('my-own') });
    expect(rig.step(5).playing?.by).toBe('panel');
    expect(rig.orders).toEqual([]);
  });
  it('waits between shots, and says when the next one comes', () => {
    const rig = new Rig('auto');
    const first = rig.step(5);
    expect(first.offer).not.toBeNull();
    expect(first.next).toBeGreaterThan(rig.now);
    rig.step(40);
    expect(rig.plays).toHaveLength(1);
    rig.step(330);
    expect(rig.plays).toHaveLength(2);
    expect(rig.plays[0]).not.toBe(rig.plays[1]);
  });
  it('keeps quiet after the pilot picks a view', () => {
    const rig = new Rig('auto');
    rig.step(5);
    rig.status = status({ camera: { state: 2, view: 'instrument', index: 3 } });
    expect(rig.step(20).text).toMatch(/camera is yours/);
    rig.step(QUIET_MS / 1000 - 25);
    expect(rig.plays).toEqual([]);
    rig.step(30);
    expect(rig.plays).toHaveLength(1);
  });
  it('does not take the view given back after a shot for the pilot’s choice', () => {
    const rig = new Rig('auto');
    rig.step(20);
    rig.end('finished');
    rig.status = status({ camera: { state: 3, view: 'fixed', index: 0 } });
    rig.step(1);
    rig.status = status();
    rig.step(10);
    expect(rig.memory.quietUntil).toBe(0);
  });
  it('keeps quiet when a view key ended the shot, or the pilot asked for the view', () => {
    const rig = new Rig('auto');
    rig.step(20);
    rig.end('viewPicked');
    rig.step(1);
    expect(rig.memory.quietUntil - rig.now).toBe(QUIET_MS);
    expect(giveBack(rig.memory, rig.now + 5000).quietUntil).toBe(rig.now + 5000 + QUIET_MS);
  });
  it('tries another shot, later, when one is refused', () => {
    const rig = new Rig('auto');
    rig.obeys = false;
    rig.step(20);
    expect(rig.plays).toHaveLength(1);
    rig.step(40);
    expect(rig.plays).toHaveLength(2);
    expect(rig.plays[0]).not.toBe(rig.plays[1]);
  });
  it('starts nothing without fresh data', () => {
    const rig = new Rig('auto');
    rig.status = null;
    expect(rig.step(60)).toMatchObject({ linked: false, offer: null });
    const old = direct(rig.memory, {
      now: rig.now,
      sample: { ...CRUISE, at: rig.now - 10_000 },
      status: status(),
      statusAt: rig.now,
      moves: MOVES,
      plan: null,
    });
    expect(old.view.text).toMatch(/no flight data/);
    expect(rig.orders).toEqual([]);
  });
  it('ends its shot when the flight data stops', () => {
    const rig = new Rig('auto');
    rig.step(20);
    const blind = direct(rig.memory, {
      now: rig.now + 1000,
      sample: null,
      status: rig.status,
      statusAt: rig.now,
      moves: MOVES,
      plan: null,
    });
    expect(blind.orders).toEqual([{ do: 'stop' }]);
    const mute = direct(rig.memory, {
      now: rig.now + 9000,
      sample: null,
      status: rig.status,
      statusAt: rig.now,
      moves: MOVES,
      plan: null,
    });
    expect(mute.orders).toEqual([{ do: 'stop' }]);
  });
});

describe('Suggest and Off', () => {
  it('offers, and moves nothing until Play is pressed', () => {
    const rig = new Rig('suggest');
    rig.sample = PARKED;
    const { offer } = rig.step(100);
    expect(['gate-orbit', 'nose-gear']).toContain(offer?.id);
    expect(rig.orders).toEqual([]);
    const go = playOffer(rig.memory, rig.now);
    expect(go?.order).toEqual({ do: 'play', id: offer?.id, by: 'pilot' });
    if (!go) return;
    rig.memory = go.memory;
    rig.take(go.order);
    expect(playOffer(rig.memory, rig.now)).toBeNull();
    // The pilot's own choice goes on when the brake comes off.
    rig.sample = { ...PARKED, brake: false };
    expect(rig.step(2).playing?.by).toBe('pilot');
    expect(rig.orders).toHaveLength(1);
  });
  it('offers another one on request, and what fits when the flight moves on', () => {
    const rig = new Rig('suggest');
    rig.sample = PARKED;
    rig.step();
    rig.memory = anotherOffer(rig.memory);
    expect(rig.step().offer).not.toBeNull(); // all turned down: they come back
    rig.sample = { ...PARKED, brake: false, gs: 12 };
    expect(rig.step().offer?.id).toMatch(/taxi-roadside|nose-gear/);
    rig.sample = { ...PARKED, brake: false, gs: 80 };
    expect(rig.step()).toMatchObject({
      offer: null,
      text: expect.stringMatching(/Fly on/) as string,
    });
    expect(anotherOffer(rig.memory)).toBe(rig.memory);
  });
  it('gives shots to choose from, each once, and keeps them in place while they fit', () => {
    const rig = new Rig('suggest');
    const { offer, others } = rig.step();
    const ids = [offer, ...others].map((o) => o?.id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    const again = rig.step(30);
    expect([again.offer, ...again.others].map((o) => o?.id)).toEqual(ids);
    // Any of them can be played, and nothing else.
    expect(playOffer(rig.memory, rig.now, ids.at(-1))?.order).toMatchObject({ id: ids.at(-1) });
    expect(playOffer(rig.memory, rig.now, 'gate-orbit')).toBeNull();
    // Auto has one: what it plays next is never a question.
    expect(new Rig('auto').step(5).others).toEqual([]);
  });
  it('does nothing when it is off', () => {
    const rig = new Rig('off');
    expect(rig.step(60)).toMatchObject({ offer: null, text: '' });
    expect(rig.orders).toEqual([]);
  });
});

describe('choosing', () => {
  const ask = (o: Partial<Parameters<typeof chooseMove>[0]>) =>
    chooseMove({
      moves: MOVES,
      plan: null,
      sample: CRUISE,
      phase: 'Cruise',
      aircraft: status().aircraft,
      played: [],
      skipped: [],
      seed: 1,
      ...o,
    });
  it('follows the plan first, each beat once and in its own phase', () => {
    const plan: ShotPlan = {
      say: '',
      beats: [
        { phase: 'Climb', move: 'high-orbit', why: 'Later', title: '' },
        { phase: 'Cruise', move: 'side-arc', why: 'The wing over the sea', title: '' },
      ],
    };
    expect(ask({ plan })).toMatchObject({
      id: 'side-arc',
      why: 'The wing over the sea',
      planned: true,
    });
    expect(ask({ plan, played: ['side-arc'] })).toMatchObject({ id: 'high-orbit', planned: false });
  });
  it('knows the gear, the aircraft and how long a shot may be', () => {
    expect(ask({ played: ['side-arc', 'high-orbit'] })?.id).not.toBe('main-gear');
    expect(fits(MOVES[8] ?? move('x', {}), CRUISE, status().aircraft)).toBe(false);
    expect(fits(MOVES[8] ?? move('x', {}), CRUISE, { model: 'C172', wingspanM: 11 })).toBe(true);
    expect(movesFor(MOVES, 'Gate').map((m) => m.id)).toEqual(['gate-orbit', 'nose-gear']);
    expect(movesFor(MOVES, 'Taxi in').map((m) => m.id)).toEqual(['nose-gear', 'taxi-roadside']);
    expect(movesFor(MOVES, 'Landing')).toEqual([]);
  });
});
