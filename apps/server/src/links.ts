import type { Connections } from '@flight-studio/core';
import { isRemoteCockpit } from '@flight-studio/media';
import { linkCamera, mockCamera, type CameraLink } from '@flight-studio/sim';
import { signedIn } from './claude';
import type { Config } from './config';
import type { Director } from './director';
import { remoteCockpitAnswers, type Recordings } from './recording';
import type { Remote } from './remote';

const TICK_MS = 1000;
/** A page that is reloaded, or a phone that wakes up, doesn't drop the link. */
const LINGER_MS = 10_000;
/** Shot Director speaks every second. Silent for longer, it is not there. */
const HEARD_MS = 6000;
/** How long a new link may take before its silence means something. */
const SETTLE_MS = 8000;
const COCKPIT_MS = 10_000;
const SIGNED_IN_MS = 10 * 60_000;
const NOT_YET_MS = 60_000;
const ASKED_MS = 5000;

/** What one link to the simulator sees. */
export interface Seen {
  /** Whether the simulator answers; null until it is known. */
  readonly up: boolean | null;
  /** Since when `up` is so. */
  readonly since: number;
  /** When Shot Director last spoke. */
  readonly heardAt: number;
}
type InSim = Pick<Connections, 'simulator' | 'camera'>;
const UNKNOWN: InSim = { simulator: 'unknown', camera: 'unknown' };

export function readSeen(s: Seen | null, now: number): InSim {
  if (s?.up !== true) return s?.up === false ? { ...UNKNOWN, simulator: 'down' } : UNKNOWN;
  return {
    simulator: 'up',
    camera:
      now - s.heardAt < HEARD_MS
        ? 'up'
        : now - s.since > SETTLE_MS
          ? 'silent'
          : ('unknown' as const),
  };
}

/** The link changes hands when a recording starts or ends: what was just known holds until the new one speaks. */
export function holdOver(next: InSim, last: InSim, lastAt: number, now: number): InSim {
  if (now - lastAt > SETTLE_MS) return next;
  if (next.simulator === 'unknown') return last;
  if (next.simulator === 'up' && next.camera === 'unknown') return { ...next, camera: last.camera };
  return next;
}

export interface LinksParts {
  readonly config: Config;
  readonly recordings: Recordings;
  readonly director: Director;
  readonly remote: Remote;
  /** Is a page open? */
  readonly watched: () => boolean;
  readonly changed: () => void;
}

/**
 * Knows what Flight-Studio is connected to. It holds one light link to the simulator, which only listens to Shot
 * Director, while a page is open and nothing is recorded. During a recording it asks the live director instead.
 */
export class Links {
  private link: CameraLink | null = null;
  private idle: Seen | null = null;
  private watchedAt = -Infinity;
  private sim = { last: UNKNOWN, at: -Infinity };
  private claude = {
    state: 'unknown' as Connections['claude'],
    at: -Infinity,
    busy: false,
    of: '',
  };
  private cockpit = {
    state: 'unknown' as Connections['remoteCockpit'],
    at: -Infinity,
    busy: false,
  };
  private told = '';
  private shut = false;
  private current: Connections;
  private readonly timer: NodeJS.Timeout;
  constructor(private readonly p: LinksParts) {
    this.current = this.read();
    this.told = JSON.stringify(this.current);
    this.timer = setInterval(() => {
      this.tick();
    }, TICK_MS).unref();
  }

  get view(): Connections {
    return this.current;
  }
  /** Looks again now, for someone who just installed something or signed in. */
  again(): void {
    if (Date.now() - this.claude.at < ASKED_MS || this.p.recordings.on) return;
    this.p.config.refresh();
    this.claude.at = -Infinity;
    this.cockpit.at = -Infinity;
    this.tick();
  }
  close(): void {
    this.shut = true;
    clearInterval(this.timer);
    this.drop();
  }

  private tick(): void {
    if (this.shut) return;
    const now = Date.now();
    if (this.p.watched()) this.watchedAt = now;
    const watched = now - this.watchedAt < LINGER_MS;
    if (watched && !this.p.director.seen) this.hold();
    else this.drop();
    if (watched) {
      this.askClaude(now);
      this.askCockpit(now);
    }
    this.look();
  }
  private hold(): void {
    if (this.link) return;
    const onStatus = () => {
      if (!this.idle) return;
      const first = Date.now() - this.idle.heardAt > HEARD_MS;
      this.idle = { ...this.idle, heardAt: Date.now() };
      if (first) this.look();
    };
    const onLink = (up: boolean) => {
      if (!this.idle || this.idle.up === up) return;
      this.idle = { up, since: Date.now(), heardAt: 0 };
      this.look();
    };
    const { mock } = this.p.config;
    this.idle = { up: mock ? true : null, since: Date.now(), heardAt: 0 };
    this.link = mock
      ? mockCamera(onStatus)
      : linkCamera(onStatus, { name: 'Flight-Studio status', onLink, idle: true });
  }
  private drop(): void {
    this.idle = null;
    this.link?.close();
    this.link = null;
  }

  private askClaude(now: number): void {
    const c = this.claude;
    const command = this.p.config.claudeFound;
    const of = command?.join(' ') ?? '';
    if (!command) {
      this.claude = { state: 'missing', at: now, busy: false, of };
      return;
    }
    const wait = c.state === 'signed-in' ? SIGNED_IN_MS : NOT_YET_MS;
    // Nothing is started while a flight is recorded: what was known before stands.
    if (c.busy || (c.of === of && now - c.at < wait) || this.p.recordings.on) return;
    this.claude = { state: c.of === of ? c.state : 'unknown', at: now, busy: true, of };
    void signedIn(command, this.p.config.data).then((state) => {
      this.claude = { ...this.claude, state, busy: false };
      this.look();
    });
  }
  private askCockpit(now: number): void {
    const c = this.cockpit;
    const { mock, settings } = this.p.config;
    if (!isRemoteCockpit(settings.remoteCockpit)) {
      this.cockpit = { state: 'unset', at: -Infinity, busy: false };
      return;
    }
    if (c.busy || now - c.at < COCKPIT_MS) return;
    this.cockpit = { state: c.state === 'unset' ? 'unknown' : c.state, at: now, busy: true };
    void (mock ? Promise.resolve(true) : remoteCockpitAnswers()).then((up) => {
      this.cockpit = { ...this.cockpit, state: up ? 'up' : 'down', busy: false };
      this.look();
    });
  }

  private read(): Connections {
    const now = Date.now();
    const fresh = readSeen(this.p.director.seen ?? this.idle, now);
    const sim = holdOver(fresh, this.sim.last, this.sim.at, now);
    // Only what was seen counts as known: a value held over must run out.
    if (fresh.simulator !== 'unknown' && fresh.camera !== 'unknown')
      this.sim = { last: fresh, at: now };
    else if (fresh.simulator === 'down') this.sim = { last: fresh, at: now };
    const { on, devices, problem } = this.p.remote.view();
    return {
      ...sim,
      claude: this.claude.state,
      remoteCockpit: this.cockpit.state,
      phone: { on, devices: devices.length, problem },
    };
  }
  private look(): void {
    if (this.shut) return;
    this.current = this.read();
    const text = JSON.stringify(this.current);
    if (text === this.told) return;
    this.told = text;
    this.p.changed();
  }
}
