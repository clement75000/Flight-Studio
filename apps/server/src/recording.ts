import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  recordingSchema,
  type Check,
  type Health,
  type Recording,
  type RecordMode,
} from '@flight-studio/core';
import { isRemoteCockpit, run, type RecorderConfig } from '@flight-studio/media';
import { simulatorAnswers } from '@flight-studio/sim';
import { readJson, writeWhole, type Config } from './config';
import { disk } from './disk';
import { readLines, type Flights } from './flights';
import { HELD, type Jobs } from './jobs';
import { Refused, said } from './refused';

const GB = 1e9;
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const remoteCockpitAnswers = (): Promise<boolean> =>
  fetch('http://127.0.0.1:4380/api/v1/health', { signal: AbortSignal.timeout(2500) })
    .then((r) => r.ok)
    .catch(() => false);

/** Whether the flight fits, in words. Measured on a real one: 4.3 GB of picture and 1.2 GB of sound for 100 minutes. */
export function diskCheck(free: number): Check {
  const hours = free / (3.5 * GB);
  const long = hours < 1 ? 'less than 1 hour' : `about ${Math.floor(hours)} hour`;
  return {
    id: 'disk',
    name: 'Room on the disk',
    state: free < 5 * GB ? 'bad' : hours < 3 ? 'warn' : 'ok',
    text: `${Math.round(free / GB)} GB free, ${long}${hours < 2 ? '' : 's'} of flight`,
    ...(free < 5 * GB
      ? { fix: 'See what your flights take, under Settings, or choose another flights folder.' }
      : {}),
  };
}

/** Starts, watches and ends the recorder process. All its state is in a file, so it is found again after a restart. */
export class Recordings {
  private readonly statePath: string;
  private wasOn = false;
  private readonly timer: NodeJS.Timeout;
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly command: string[],
    private readonly changed: () => void,
    private readonly ended: (r: Recording) => void,
  ) {
    this.statePath = join(config.data, 'recording.json');
    this.wasOn = this.now?.state !== 'done';
    this.timer = setInterval(() => {
      this.watch();
    }, 1000).unref();
  }
  close(): void {
    clearInterval(this.timer);
  }

  private read(): Recording | null {
    const r = recordingSchema.safeParse(readJson(this.statePath));
    return r.success ? r.data : null;
  }
  get now(): Recording | null {
    const r = this.read();
    if (!r || !this.isOn(r) || alive(r.pid)) return r;
    // It may have written its end and gone since it was read.
    const last = this.read() ?? r;
    if (!this.isOn(last)) return last;
    return {
      ...last,
      state: 'failed',
      message: 'The recorder ended unexpectedly. What it filmed up to then is kept.',
    };
  }
  private isOn = (r: Recording | null): boolean =>
    r !== null && ['starting', 'recording', 'finishing'].includes(r.state);
  get on(): boolean {
    return this.isOn(this.now);
  }

  private watch() {
    const r = this.now;
    const on = this.isOn(r);
    if (on || this.wasOn) this.changed();
    if (this.wasOn && !on && r) {
      if (r.message.startsWith('The recorder ended')) this.salvage(r);
      this.ended(r);
    }
    this.wasOn = on;
  }

  /** A recorder that was killed wrote no start times: rough ones keep its footage usable. */
  private salvage(r: Recording) {
    writeWhole(this.statePath, JSON.stringify(r));
    if (r.test) return;
    try {
      if (!this.flights.marks(r.flight).some((m) => m.step === r.take))
        appendFileSync(
          join(this.flights.folder(r.flight), 'marks.jsonl'),
          `${JSON.stringify({ step: r.take, startMs: r.startedAt, endMs: r.beat, gameStartMs: r.startedAt, audioStartMs: r.startedAt, appStartMs: null })}\n`,
        );
    } catch {
      /* the flight was removed */
    }
  }

  /** `connected`: the simulator is already known to answer, so it is not asked again. */
  async preflight(mode: RecordMode, jobs: Jobs, connected = false): Promise<Check[]> {
    this.config.refresh();
    const wanted = new Set([
      'library',
      'ffmpeg',
      'skills',
      'card',
      'sound',
      ...(this.config.settings.director === 'off' ? [] : ['camera']),
      ...(mode === 'app' ? ['remote-cockpit'] : []),
    ]);
    const checks = this.config
      .checks()
      .filter((c) => wanted.has(c.id))
      .map((c) =>
        mode === 'app' && c.id === 'remote-cockpit' && c.state !== 'ok'
          ? { ...c, state: 'bad' as const }
          : c,
      );
    const { settings } = this.config;
    // A folder that is gone has no room to tell of: its own check says so.
    const free = settings.library ? await disk.free(settings.library) : null;
    if (free !== null) checks.push(diskCheck(free));
    const sim = this.config.mock || connected || (await simulatorAnswers());
    checks.push({
      id: 'simulator',
      name: 'Simulator',
      state: sim ? 'ok' : 'bad',
      text: sim ? 'Connected' : 'Not answering',
      ...(sim ? {} : { fix: 'Start Microsoft Flight Simulator and load a flight.' }),
    });
    if (mode === 'app') {
      const up = await remoteCockpitAnswers();
      checks.push({
        id: 'app',
        name: 'Remote Cockpit is running',
        state: up ? 'ok' : 'bad',
        text: up ? 'Answering' : 'Not answering',
        ...(up ? {} : { fix: 'Start Remote Cockpit, then check again.' }),
      });
    }
    checks.push({
      id: 'work',
      name: 'Nothing heavy is running',
      state: jobs.running ? 'bad' : 'ok',
      text: jobs.running ? 'A job is still running' : 'Free',
      ...(jobs.running ? { fix: 'Let it finish, or stop it.' } : {}),
    });
    return checks;
  }

  start(
    o: {
      flight: string | null;
      title: string;
      brief?: string;
      format?: string | null;
      mode: RecordMode;
      test: boolean;
    },
    jobs: Jobs,
  ): Recording {
    if (this.on) throw new Refused(409, 'A recording is already running.');
    if (jobs.running)
      throw new Refused(
        409,
        'A job is still running. Let it finish or stop it, so the simulator keeps its power.',
      );
    if (o.flight && jobs.held(o.flight)) throw new Refused(409, HELD);
    const { tools, settings, mock } = this.config;
    if (o.mode === 'app' && !isRemoteCockpit(settings.remoteCockpit))
      throw new Refused(409, 'Remote Cockpit was not found. Give its folder under Settings.');
    const format = this.flights.format(o.format ?? null, o.flight ?? undefined);
    const flight = o.test ? 'test' : (o.flight ?? this.flights.create(o.title || 'Flight'));
    const folder = o.test ? join(this.config.data, 'test') : this.flights.folder(flight);
    if (o.test) rmSync(folder, { recursive: true, force: true });
    else {
      this.flights.adoptPlan(flight);
      if (format) this.flights.setMeta(flight, { format });
      if (o.brief) this.flights.setMeta(flight, { brief: o.brief });
    }
    mkdirSync(folder, { recursive: true });
    rmSync(join(folder, 'STOP'), { force: true }); // here, not in the recorder: Stop may be pressed while it starts
    const n = o.test ? 1 : this.flights.marks(flight).length + 1;
    let take = `${String(n).padStart(2, '0')}-take`;
    for (let k = n + 1; existsSync(join(folder, 'video', take)); k++)
      take = `${String(k).padStart(2, '0')}-take`;
    if (o.mode === 'app')
      writeWhole(
        join(folder, 'session.json'),
        JSON.stringify(
          {
            baseUrl: 'http://127.0.0.1:4380',
            capture: {
              outputIdx: settings.monitor,
              crop: 'auto',
              encoder: settings.encoder,
              audioDevice: settings.audioDevice,
              ...(settings.appWindow ? { appWindow: settings.appWindow } : {}),
            },
            watch: { startPath: '/flight/map', maxMinutes: 0 },
          },
          null,
          2,
        ),
      );
    const config: RecorderConfig = {
      flight,
      folder,
      take,
      mode: o.mode,
      test: o.test,
      mock,
      seconds: o.test ? (mock ? 3 : 10) : 0,
      monitor: settings.monitor,
      encoder: settings.encoder,
      capture: settings.capture,
      audioDevice: settings.audioDevice,
      ffmpeg: tools.ffmpeg,
      ffprobe: tools.ffprobe,
      python: this.config.python,
      skills: tools.skills,
      remoteCockpit: settings.remoteCockpit,
      statePath: this.statePath,
    };
    const file = join(this.config.data, 'recorder.json');
    writeWhole(file, JSON.stringify(config));
    const [program = process.execPath, ...args] = this.command;
    const p = spawn(program, [...args, file], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    p.on('error', () => {});
    p.unref();
    const now = Date.now();
    const state: Recording = recordingSchema.parse({
      flight,
      take,
      mode: o.mode,
      test: o.test,
      pid: p.pid ?? 0,
      startedAt: now,
      beat: now,
      state: 'starting',
    });
    writeWhole(this.statePath, JSON.stringify(state));
    this.wasOn = true;
    this.changed();
    return state;
  }

  private folderOf(r: Recording): string {
    return r.test ? join(this.config.data, 'test') : this.flights.folder(r.flight);
  }
  stop(): void {
    const r = this.now;
    if (!r || !this.isOn(r)) throw new Refused(409, 'Nothing is being recorded.');
    writeFileSync(join(this.folderOf(r), 'STOP'), '');
  }
  mark(): void {
    const r = this.now;
    if (!r || !this.isOn(r)) throw new Refused(409, 'Nothing is being recorded.');
    const dir = join(this.folderOf(r), 'logs');
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `${r.take}.marks.jsonl`), `${JSON.stringify({ at: Date.now() })}\n`);
  }
  /** How many moments were marked in the take that runs. */
  get marks(): number {
    const r = this.now;
    if (!r || !this.isOn(r)) return 0;
    return readLines(join(this.folderOf(r), 'logs', `${r.take}.marks.jsonl`), z.object({})).length;
  }
  testHealth(): Health | null {
    return (
      (
        readJson(join(this.config.data, 'test', 'studio', 'health', '01-take.json')) as {
          health?: Health;
        } | null
      )?.health ?? null
    );
  }

  /** Pairs the recording window with Remote Cockpit, with the code its server shows. */
  async pair(code: string): Promise<void> {
    if (!/^\d{6}$/.test(code)) throw new Refused(422, 'The code has 6 digits.');
    const { tools, settings } = this.config;
    if (!isRemoteCockpit(settings.remoteCockpit))
      throw new Refused(409, 'Remote Cockpit was not found. Give its folder under Settings.');
    const dir = join(tools.skills, 'sim-session', 'scripts');
    const folder = join(this.config.data, 'pairing');
    mkdirSync(folder, { recursive: true });
    try {
      await run(
        process.execPath,
        [join(dir, 'run-step.mjs'), join(dir, 'steps', '00-pair.mjs'), '--session', folder],
        {
          cwd: settings.remoteCockpit,
          env: { PAIR_CODE: code, REPO_ROOT: settings.remoteCockpit, FFMPEG: tools.ffmpeg },
          signal: AbortSignal.timeout(60_000),
        },
      );
    } catch (e) {
      throw new Refused(
        422,
        `Pairing did not work. The code changes every 10 minutes: use the newest one. ${said(e).split('\n').at(-1) ?? ''}`,
      );
    }
  }
}
