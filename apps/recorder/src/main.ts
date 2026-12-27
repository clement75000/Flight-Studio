// Records one take, then measures it. Its own process: closing or restarting the app never ends a recording.
//   node recorder.js <config.json>
// It ends when a file named STOP appears in the flight's folder, at its time limit, or when the disk is nearly full.
import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { followPhase, startPhases, type Recording, type Sample } from '@flight-studio/core';
import { sampleFlight } from '@flight-studio/core/testing';
import {
  captureArgs,
  gameArea,
  killTree,
  measure,
  type RecorderConfig,
} from '@flight-studio/media';
import { mockSimulator, watchSimulator, type SimListener } from '@flight-studio/sim';
import { writeLastState, writeState } from './state';

const c = JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8')) as RecorderConfig;
const LOW_DISK = 2e9;
const video = join(c.folder, 'video', c.take);
const logs = join(c.folder, 'logs');
const stopFile = join(c.folder, 'STOP');
for (const d of [video, logs, join(c.folder, 'studio', 'health')])
  mkdirSync(d, { recursive: true });
try {
  setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  /* the simulator comes first, when allowed */
}

const startMs = Date.now();
const t = () => (Date.now() - startMs) / 1000;
const log = (line: string) => {
  appendFileSync(join(logs, `${c.take}.recorder.log`), `[${t().toFixed(1)}s] ${line}\n`);
};
let state: Recording = {
  flight: c.flight,
  take: c.take,
  mode: c.mode,
  test: c.test,
  pid: process.pid,
  startedAt: startMs,
  beat: startMs,
  state: 'starting',
  message: '',
  bytes: 0,
  freeBytes: 0,
  simulator: false,
  aircraft: '',
  phase: '',
  alt: null,
  ias: null,
  sound: false,
};
/** When it can't be written, the next beat will do. */
function tell(change: Partial<Recording> = {}) {
  state = { ...state, ...change, beat: Date.now() };
  writeState(c.statePath, state);
}
const size = (f: string) => {
  try {
    return statSync(f).size;
  } catch {
    return 0;
  }
};
const free = () => {
  try {
    const s = statfsSync(c.folder);
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
};

// Telemetry, for every kind of take.
const seen = { last: null as Sample | null, flight: startPhases() };
const telemetry = createWriteStream(join(logs, `${c.take}.telemetry.jsonl`), { flags: 'a' });
const listener: SimListener = {
  onSample: (s) => {
    seen.last = s;
    seen.flight = followPhase(seen.flight, s);
    telemetry.write(`${JSON.stringify(s)}\n`);
  },
  onAircraft: (aircraft) => {
    state = { ...state, aircraft };
  },
  onLink: (simulator) => {
    state = { ...state, simulator };
    log(simulator ? 'simulator connected' : 'simulator gone');
  },
};
const sim = c.mock
  ? mockSimulator(sampleFlight(0, 5), listener)
  : watchSimulator('Flight-Studio', listener);

const ended = (p: ChildProcess) =>
  new Promise<number | null>((resolve) => {
    if (p.exitCode !== null) resolve(p.exitCode);
    else p.once('exit', resolve);
  });
/** Waits for a program to end, and ends it when it does not: what it wrote is kept, second by second. */
async function endWithin(p: ChildProcess, seconds: number): Promise<void> {
  const timer = setTimeout(() => {
    log('it did not end when asked');
    killTree(p.pid);
  }, seconds * 1000);
  await ended(p);
  clearTimeout(timer);
}
let failure = '';
let words = '';
const hear = (p: ChildProcess) =>
  p.stderr?.setEncoding('utf8').on('data', (d: string) => {
    words = (words + d).slice(-1500);
  });

interface Shots {
  add: (shot: unknown) => void;
  end: () => void;
}
interface Running {
  readonly main: ChildProcess;
  readonly finish: () => Promise<void>;
}

/** The game alone: picture, sound, and Shot Director's takes. */
async function game(): Promise<Running> {
  const area = c.mock || c.capture === 'gfxcapture' ? null : gameArea();
  log(area ? `game window ${area}` : 'whole monitor');
  const picture = spawn(
    c.ffmpeg,
    captureArgs({
      monitor: c.monitor,
      encoder: c.encoder,
      method: c.capture,
      mock: c.mock,
      area,
      out: join(video, 'game.mkv'),
    }),
    { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true },
  );
  hear(picture);
  // Capture alone runs above normal: it costs little, and must not miss its ticks when the game takes every core.
  try {
    if (picture.pid && !c.mock) setPriority(picture.pid, constants.priority.PRIORITY_ABOVE_NORMAL);
  } catch {
    /* best effort */
  }
  const gameStartMs = Date.now();
  let audioStartMs: number | null = null;
  let sound: ChildProcess | null = null;
  const wav = join(video, 'game.wav');
  if (c.mock) {
    sound = spawn(
      c.ffmpeg,
      [
        '-v',
        'error',
        '-y',
        '-re',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=180:sample_rate=48000',
        '-ac',
        '2',
        wav,
      ],
      { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true },
    );
    audioStartMs = gameStartMs;
  } else if (c.python) {
    sound = spawn(
      c.python,
      ['-I', join(c.skills, 'sim-session', 'scripts', 'audio_rec.py'), wav, c.audioDevice],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    sound.stdout?.setEncoding('utf8').on('data', (d: string) => {
      const m = /audio-start (\d+)/.exec(d);
      if (m) audioStartMs = Number(m[1]);
      if (d.includes('audio-stats')) log(d.trim());
    });
    sound.stderr?.setEncoding('utf8').on('data', (d: string) => {
      log(`sound: ${d.trim().split('\n').at(-1) ?? ''}`);
    });
  }
  const shots = c.mock ? null : await followShotDirector();
  return {
    main: picture,
    finish: async () => {
      shots?.();
      for (const p of [picture, sound])
        if (p && p.exitCode === null) {
          p.stdin?.on('error', () => {});
          p.stdin?.write('q');
          await endWithin(p, 20);
        }
      appendFileSync(
        join(c.folder, 'marks.jsonl'),
        `${JSON.stringify({ step: c.take, startMs, endMs: Date.now(), gameStartMs, audioStartMs, appStartMs: null, video: null, failed: false })}\n`,
      );
    },
  };
}

/** Logs the camera moves the pilot plays from Shot Director, with the skill's own reader. */
async function followShotDirector(): Promise<(() => void) | null> {
  try {
    const at = (n: string) => pathToFileURL(join(c.skills, 'sim-session', 'scripts', n)).href;
    const { shotDirectorLog, watchShotDirector } = (await import(at('shot-director.mjs'))) as {
      shotDirectorLog: () => string | null;
      watchShotDirector: (o: object) => { stop: () => void };
    };
    const { shotTracker } = (await import(at('camera-shots.mjs'))) as {
      shotTracker: (o: object) => Shots;
    };
    const file = shotDirectorLog();
    if (!file) {
      log('no Shot Director log found');
      return null;
    }
    const shots = shotTracker({ jsonl: join(logs, `${c.take}.shots.jsonl`), take: c.take, log, t });
    const w = watchShotDirector({
      file,
      take: c.take,
      add: shots.add,
      t,
      log,
      aircraft: () =>
        seen.last ? { onGround: seen.last.onGround, ias: seen.last.ias, alt: seen.last.alt } : null,
    });
    return () => {
      w.stop();
      shots.end();
    };
  } catch (e) {
    log(`Shot Director is not followed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** The game and Remote Cockpit: the sim-session skill does it all, in this flight's folder. */
function withApp(): Running {
  const p = spawn(
    process.execPath,
    [
      join(c.skills, 'sim-session', 'scripts', 'run-step.mjs'),
      join(c.skills, 'sim-session', 'scripts', 'steps', '90-watch.mjs'),
      '--record',
      '--name',
      c.take,
      '--session',
      c.folder,
    ],
    {
      cwd: c.remoteCockpit,
      env: { ...process.env, REPO_ROOT: c.remoteCockpit, FFMPEG: c.ffmpeg },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  hear(p);
  p.stdout?.resume();
  return {
    main: p,
    finish: async () => {
      // The skill ends on the same file, but clears it while it starts: say it until it is heard.
      const say = setInterval(() => {
        writeFileSync(stopFile, '');
      }, 500);
      await endWithin(p, 300);
      clearInterval(say);
    },
  };
}

try {
  if (!c.mock && free() < LOW_DISK)
    throw new Error('The disk is nearly full: free at least 2 GB first.');
  tell();
  const running = c.mode === 'app' ? withApp() : await game();
  let gone = false;
  running.main.once('error', (e) => {
    gone = true;
    words = e.message;
  });
  running.main.once('exit', () => {
    gone = true;
  });
  let stopping = false;
  while (!gone && !stopping) {
    await new Promise((r) => setTimeout(r, 500));
    const freeBytes = free();
    const { last, flight } = seen;
    const wav = size(join(video, 'game.wav'));
    tell({
      state: size(join(video, 'game.mkv')) > 0 ? 'recording' : state.state,
      bytes: size(join(video, 'game.mkv')) + wav + size(join(video, 'app.mkv')),
      freeBytes,
      sound: wav > 5000,
      ...(last
        ? { phase: flight.phase ?? '', alt: Math.round(last.alt), ias: Math.round(last.ias) }
        : {}),
    });
    if (freeBytes < LOW_DISK) {
      state = {
        ...state,
        message: 'The disk is nearly full, so the recording was ended and kept.',
      };
      writeFileSync(stopFile, '');
    }
    stopping = existsSync(stopFile) || (c.seconds > 0 && t() > c.seconds);
  }
  if (gone && !stopping && c.mode === 'game')
    failure = `The recording stopped by itself. ${words.trim().split('\n').at(-1) ?? ''}`;
  tell({ state: 'finishing' });
  await running.finish();
  if (c.mode === 'app' && running.main.exitCode)
    failure = `The recording failed. ${words.trim().split('\n').at(-1) ?? ''}`;
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
}
sim.stop();
await new Promise((r) => {
  telemetry.end(r);
});
if (size(join(video, 'game.mkv')) > 0)
  try {
    const m = await measure(c.skills, c.ffprobe, c.take, video);
    writeFileSync(join(c.folder, 'studio', 'health', `${c.take}.json`), JSON.stringify(m));
  } catch (e) {
    log(`not measured: ${e instanceof Error ? e.message : String(e)}`);
  }
rmSync(stopFile, { force: true });
if (failure) log(failure);
state = {
  ...state,
  state: failure ? 'failed' : 'done',
  message: failure || state.message,
  beat: Date.now(),
};
if (!(await writeLastState(c.statePath, state))) log('the end could not be written down');
process.exit(failure ? 1 : 0);
