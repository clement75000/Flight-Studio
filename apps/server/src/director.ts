import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  anotherOffer,
  cameraStatusSchema,
  direct,
  giveBack,
  playOffer,
  startDirector,
  type CameraStatus,
  type DirectorMemory,
  type DirectorMode,
  type DirectorView,
  type Order,
  type Recording,
  type Sample,
  type ShotPlan,
} from '@flight-studio/core';
import { sampleFlight } from '@flight-studio/core/testing';
import {
  linkCamera,
  mockCamera,
  mockSimulator,
  watchSimulator,
  type CameraLink,
} from '@flight-studio/sim';
import type { Config } from './config';
import type { Flights } from './flights';
import type { Seen } from './links';
import type { Recordings } from './recording';
import { Refused } from './refused';

const TICK_MS = 500;
const AFTER_LANDING = ['Descent', 'Approach', 'Landing', 'Taxi in', 'Parked'];

interface Flying {
  readonly recording: Recording;
  readonly camera: CameraLink;
  readonly sim: { stop: () => void };
  readonly plan: ShotPlan | null;
  memory: DirectorMemory;
  sample: Sample | null;
  status: CameraStatus | null;
  statusAt: number;
  view: DirectorView | null;
  /** Whether the simulator answers; null until it has. */
  up: boolean | null;
  upAt: number;
}

/**
 * Runs the live director while a flight is recorded. It lives in the server, not in the recorder: when the
 * app is closed no new shot can start, and Shot Director ends the last one and gives the view back by itself.
 */
export class Director {
  private flying: Flying | null = null;
  private readonly pace: number;
  private readonly timer: NodeJS.Timeout;
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly recordings: Recordings,
    private readonly changed: () => void,
  ) {
    this.pace = config.mock ? 0.05 : 1;
    this.timer = setInterval(() => {
      this.follow();
    }, TICK_MS).unref();
  }

  get view(): DirectorView | null {
    return this.flying?.view ?? null;
  }
  /** What its own link to the simulator sees, while it runs. */
  get seen(): Seen | null {
    const f = this.flying;
    return f && { up: f.up, since: f.upAt, heardAt: f.statusAt };
  }
  setMode(mode: DirectorMode): void {
    this.config.save({ director: mode });
    const f = this.flying;
    if (f) {
      // Leaving Auto ends the shot it is playing.
      if (mode !== 'auto' && f.memory.shot?.by === 'auto') f.camera.stop();
      f.memory = { ...f.memory, mode, offer: null };
      this.look();
    }
    this.changed();
  }
  play(id: string): void {
    const f = this.on();
    if (f.memory.offer?.id !== id)
      throw new Refused(409, 'That shot no longer fits. Look at the new one.');
    const go = playOffer(f.memory, Date.now());
    if (!go) throw new Refused(409, 'A shot is already playing.');
    f.memory = go.memory;
    this.carryOut(f, go.order);
    this.changed();
  }
  another(): void {
    const f = this.on();
    f.memory = anotherOffer(f.memory);
    this.look();
    this.changed();
  }
  giveBack(): void {
    const f = this.on();
    f.memory = giveBack(f.memory, Date.now(), this.pace);
    if (!f.camera.stop())
      throw new Refused(503, 'Shot Director is not answering. Press Stop in its own panel.');
    this.look();
    this.changed();
  }
  close(): void {
    clearInterval(this.timer);
    this.end();
  }

  private on(): Flying {
    if (!this.flying)
      throw new Refused(409, 'The camera is only directed while a flight is recorded.');
    return this.flying;
  }

  private follow(): void {
    const r = this.recordings.now;
    const wanted = r && !r.test && (r.state === 'starting' || r.state === 'recording') ? r : null;
    if (
      this.flying &&
      (this.flying.recording.flight !== wanted?.flight ||
        this.flying.recording.take !== wanted.take)
    )
      this.end();
    if (wanted && !this.flying) this.begin(wanted);
    this.look();
  }
  private begin(recording: Recording): void {
    let plan: ShotPlan | null = null;
    try {
      plan = this.flights.plan(recording.flight);
    } catch {
      return; // its folder is being made
    }
    const { mock, settings } = this.config;
    const onStatus = (raw: unknown) => {
      const s = cameraStatusSchema.safeParse(raw);
      const f = this.flying;
      if (!s.success || !f) return;
      f.status = s.data;
      f.statusAt = Date.now();
    };
    const listener = {
      // Looked at as each sample comes, so a shot is ended within a second of leaving Auto's limits.
      onSample: (sample: Sample) => {
        if (this.flying) this.flying.sample = sample;
        this.look();
      },
      onAircraft: () => {},
      onLink: () => {},
    };
    const onLink = (up: boolean) => {
      const f = this.flying;
      if (!f || f.up === up) return;
      f.up = up;
      f.upAt = Date.now();
    };
    this.flying = {
      recording,
      plan,
      memory: startDirector(
        settings.director,
        Date.now(),
        AFTER_LANDING.includes(recording.phase),
        this.pace,
      ),
      sample: null,
      status: null,
      statusAt: 0,
      view: null,
      up: mock ? true : null,
      upAt: Date.now(),
      camera: mock ? mockCamera(onStatus) : linkCamera(onStatus, { onLink }),
      sim: mock
        ? mockSimulator(sampleFlight(0, 1), listener)
        : watchSimulator('Flight-Studio director data', listener),
    };
  }
  private end(): void {
    const f = this.flying;
    if (!f) return;
    this.flying = null;
    f.sim.stop();
    if (f.memory.shot?.by === 'auto') f.camera.stop();
    // The last command needs a moment to leave.
    setTimeout(() => {
      f.camera.close();
    }, 300);
    this.changed();
  }

  private look(): void {
    const f = this.flying;
    if (!f) return;
    const r = direct(f.memory, {
      now: Date.now(),
      sample: f.sample,
      status: f.status,
      statusAt: f.statusAt,
      up: f.up,
      moves: [...this.config.moves.values()].map((x) => x.move),
      plan: f.plan,
      pace: this.pace,
    });
    f.memory = r.memory;
    f.view = r.view;
    for (const o of r.orders) this.carryOut(f, o);
  }
  private carryOut(f: Flying, o: Order): void {
    if (o.do === 'stop') {
      f.camera.stop();
      return;
    }
    const found = this.config.moves.get(o.id);
    if (!found || !f.camera.play(found.take)) return; // not seen playing: another one is offered
    const dir = join(this.flights.folder(f.recording.flight), 'logs');
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, `${f.recording.take}.director.jsonl`),
      `${JSON.stringify({ at: Date.now(), id: o.id, by: o.by })}\n`,
    );
  }
}
