import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { Heard, HeardTrack, ScoreSpec, Terms } from '@flight-studio/core';
import { run } from './run';
import { duration, type Step, type Tools } from './prepare';

/** The command that runs the music skill's scripts: a Python with numpy. */
export type Python = readonly string[];

/** The Python set up for music and voices, when a package is in it. */
export function findMusicPython(dataDir: string, name: 'numpy' | 'edge_tts'): Python | null {
  const given = process.env['FS_PYTHON'];
  if (given) return given.endsWith('.mjs') ? [process.execPath, given] : [given];
  const venv = join(dataDir, 'music-venv');
  const windows = process.platform === 'win32';
  const python = join(venv, ...(windows ? ['Scripts', 'python.exe'] : ['bin', 'python']));
  const lib = join(venv, windows ? 'Lib' : 'lib');
  const packages = windows
    ? [join(lib, 'site-packages')]
    : existsSync(lib)
      ? readdirSync(lib).map((d) => join(lib, d, 'site-packages'))
      : [];
  return existsSync(python) && packages.some((p) => existsSync(join(p, name))) ? [python] : null;
}

const musicScript = (t: Tools, name: string) => join(t.skills, 'music', 'scripts', name);
export const hasMusicSkill = (skills: string): boolean =>
  ['score.py', 'library.py', 'aerial.py'].every((f) =>
    existsSync(join(skills, 'music', 'scripts', f)),
  );
/** UTF-8 whatever Windows is set to: titles have any letter, and one that can't be printed ends the script. */
export const runPython = (
  t: Tools,
  python: Python,
  file: string,
  args: readonly string[],
  step: Step,
): Promise<string> =>
  run(python[0] ?? '', [...python.slice(1), '-I', '-X', 'utf8', file, ...args], {
    // The scripts look for ffmpeg on the PATH only.
    env: { PATH: `${dirname(t.ffmpeg)}${delimiter}${process.env['PATH'] ?? ''}`, FFMPEG: t.ffmpeg },
    signal: step.signal,
  });
const music = (t: Tools, python: Python, name: string, args: readonly string[], step: Step) =>
  runPython(t, python, musicScript(t, name), args, step);

/** Short pieces to choose from, one for each style, in folders named by style and seed. */
export async function composeSamples(
  t: Tools,
  python: Python,
  out: string,
  styles: readonly string[],
  seed: number,
  step: Step,
): Promise<void> {
  for (const [i, style] of styles.entries()) {
    step.say(`Composing sample ${i + 1} of ${styles.length}`, i / styles.length);
    const args = ['sample', '--out', out, '--styles', style, '--seed', String(seed)];
    await music(t, python, 'score.py', args, step);
  }
}

/** Looks for free music and downloads a few tracks to choose from. The words go to the sites it asks. */
export async function searchMusic(
  t: Tools,
  python: Python,
  out: string,
  words: string,
  seconds: number,
  step: Step,
): Promise<void> {
  step.say('Looking for free music', null);
  // Words are never options.
  const plain = words.replace(/-{2,}/g, ' ').replace(/^[\s-]+/, '');
  await music(
    t,
    python,
    'library.py',
    ['search', plain, '--out', out, '--duration', seconds.toFixed(1), '--n', '4'],
    step,
  );
}

/** The sample the user chose, composed for the whole film. */
export async function composeScore(
  t: Tools,
  python: Python,
  sample: string,
  out: string,
  spec: ScoreSpec,
  step: Step,
): Promise<void> {
  step.say('Composing the music for the whole film: about as long as the film lasts', null);
  await music(t, python, 'score.py', ['approve', sample], step);
  mkdirSync(out, { recursive: true });
  const file = join(out, 'spec.json');
  writeFileSync(file, JSON.stringify(spec, null, 2));
  const approved = join(dirname(sample), 'approved.json');
  await music(t, python, 'score.py', ['compose', file, '--approved', approved, '--out', out], step);
}
/** Its length and tempo as the skill hears them, and how its loudness goes. */
export async function hearTrack(
  t: Tools,
  python: Python,
  file: string,
  step: Step,
): Promise<HeardTrack> {
  const seconds = await duration(t, file);
  const every = Math.max(5, Math.ceil(seconds / 40));
  const levels: number[] = [];
  await run(
    t.ffmpeg,
    [
      ...['-hide_banner', '-nostats', '-i', file, '-vn', '-af'],
      `aformat=sample_rates=8000:channel_layouts=mono,asetnsamples=n=${every * 8000}:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level`,
      ...['-f', 'null', '-'],
    ],
    {
      signal: step.signal,
      onLine: (l) => {
        const m = /Overall\.RMS_level=(-?[\d.]+|-inf)/.exec(l);
        if (m) levels.push(Math.max(-60, Number(m[1]) || -60));
      },
    },
  );
  const top = Math.max(-60, ...levels);
  // Music without a beat may have no tempo: it is still music.
  const said = await music(t, python, 'library.py', ['analyse', file], step).catch((e: unknown) => {
    if (step.signal.aborted) throw e;
    return '';
  });
  const bpm = Number(/([\d.]+) bpm/.exec(said)?.[1]);
  const bars = [...said.matchAll(/\b(\d+): ([\d.]+)/g)].map(([, n, at]) => [Number(n), Number(at)]);
  return {
    ...{ seconds, every, bpm: bpm > 0 ? Math.round(bpm) : null },
    energy: levels.map((l) => Math.round(l - top)),
    // Most often every eight bars.
    phrases: bars.filter(([n = 0]) => n > 0 && n % 8 === 0).map(([, at = 0]) => at),
  };
}
/**
 * A track the user chose, cut to the length it is needed for. `terms` for a file of their own; `whole` plays it
 * without a join, and fades out. `start` is where in the track it begins.
 */
export async function fitTrack(
  t: Tools,
  python: Python,
  track: string,
  out: string,
  {
    seconds,
    terms,
    whole,
    start = 0,
  }: { seconds: number; terms: Terms | null; whole: boolean; start?: number },
  step: Step,
): Promise<void> {
  step.say('Fitting the music to the film', null);
  const uncut = start ? ['--end', 'fade'] : ['--phrases', '0-end'];
  if (!terms) await music(t, python, 'library.py', ['approve', track], step);
  await music(
    t,
    python,
    'library.py',
    [
      'fit',
      track,
      '--duration',
      seconds.toFixed(3),
      '--out',
      out,
      ...(start ? ['--start', start.toFixed(3)] : []),
      ...(whole ? uncut : []),
      ...(terms ? ['--licence', terms.licence] : []),
      ...(terms?.credit ? ['--credit', terms.credit] : []),
    ],
    step,
  );
}
/** The credit the fitted music asks for, as the skill wrote it; empty when it needs none. */
export function creditOf(out: string): string {
  try {
    return readFileSync(join(out, 'credit.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

/** So far below its loudest moment, in dB, a sound counts as silence. */
const QUIET = 40;
/** The length of a sound, and the stretches of it in which something is heard. */
export async function hearSound(t: Tools, file: string, signal?: AbortSignal): Promise<Heard> {
  const seconds = await duration(t, file);
  const lines = async (filter: string): Promise<string> => {
    const said: string[] = [];
    await run(
      t.ffmpeg,
      ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', filter, '-f', 'null', '-'],
      { onLine: (l) => said.push(l), ...(signal ? { signal } : {}) },
    );
    return said.join('\n');
  };
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(await lines('volumedetect'))?.[1] ?? NaN);
  if (!Number.isFinite(peak) || peak < -70) return { seconds, heard: [] };
  const found = await lines(`silencedetect=noise=${(peak - QUIET).toFixed(1)}dB:d=0.3`);
  const heard: [number, number][] = [];
  let from = 0;
  let quiet = false;
  for (const [, what, at] of found.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const s = Math.min(seconds, Math.max(0, Number(at)));
    quiet = what === 'start';
    if (!quiet) from = s;
    else if (s - from > 0.02) heard.push([from, s]);
  }
  if (!quiet && seconds - from > 0.02) heard.push([from, seconds]);
  return { seconds, heard };
}

export interface MusicPiece {
  readonly file: string;
  /** On the film. */
  readonly at: number;
  /** Its own length. */
  readonly seconds: number;
  readonly gain: number;
  /** Seconds it takes to come in and to go. */
  readonly in: number;
  readonly out: number;
}
/** Lays fitted pieces one after the other, each going out under the next, as one file as long as the film. */
export async function joinMusic(
  t: Tools,
  pieces: readonly MusicPiece[],
  seconds: number,
  out: string,
  step: Step,
): Promise<void> {
  step.say('Joining the music', null);
  const lines = pieces.map((p, i) => {
    const how = [
      'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
      ...(p.in ? [`afade=t=in:d=${p.in}`] : []),
      ...(p.out ? [`afade=t=out:st=${Math.max(0, p.seconds - p.out).toFixed(3)}:d=${p.out}`] : []),
      `volume=${p.gain}dB`,
      `adelay=${Math.round(p.at * 1000)}:all=1`,
    ];
    return `[${i}:a]${how.join(',')}[p${i}]`;
  });
  const names = pieces.map((_, i) => `[p${i}]`).join('');
  // Silence as long as the film lies under them and gives the length. Padding the end instead made ffmpeg hang
  // when the padding was endless, and was left out at times when it was not.
  const under = ['-f', 'lavfi', '-t', seconds.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo'];
  await run(
    t.ffmpeg,
    [
      ...['-v', 'error', '-y', ...pieces.flatMap((p) => ['-i', p.file]), ...under],
      '-filter_complex',
      `${lines.join(';')};[${pieces.length}:a]${names}amix=inputs=${pieces.length + 1}:duration=first:normalize=0[a]`,
      // Two pieces at once may go over full scale: the mix brings that down.
      ...['-map', '[a]', '-c:a', 'pcm_f32le', out],
    ],
    { signal: step.signal },
  );
}

/** An effect where it plays on the film, as the skill's `--sfx` takes it. */
export interface SoundCue {
  readonly id: string;
  readonly file: string;
  readonly role: 'accent' | 'ambience';
  readonly at: number;
  /** Seconds into the file. */
  readonly from: number;
  /** None: to the end of the file. */
  readonly for?: number;
  readonly gain: number;
}
/** A film may end this long without music before it is worth a word, in seconds. */
const QUIET_END = 3;
/**
 * The second at which fitted music ends before its film does. The skill repeats a stretch of a track that is
 * too short; when it finds none it adds silence, and only its report tells.
 */
export async function musicEnds(t: Tools, out: string): Promise<number | null> {
  let made: { file?: string; duration?: number; edits?: readonly object[] };
  try {
    made = JSON.parse(readFileSync(join(out, 'music.json'), 'utf8')) as typeof made;
  } catch {
    return null;
  }
  // Composed music has no edits: it is as long as the film.
  if (!made.file || !made.duration || !made.edits || made.edits.some((e) => 'repeat' in e))
    return null;
  const track = await duration(t, made.file);
  return made.duration - track > QUIET_END ? track : null;
}

export interface Mix {
  /** Null: silence, for a film that only gets something else added. */
  readonly music: string | null;
  readonly level: 'under' | 'lead';
  /** Where somebody speaks, in seconds of the film. */
  readonly voices: readonly (readonly [number, number])[];
  readonly effects: readonly SoundCue[];
}
/** Puts music with the film's own sound. The picture is copied as it is. */
export async function mixSound(
  t: Tools,
  python: Python,
  picture: string,
  out: string,
  m: Mix,
  step: Step,
): Promise<void> {
  step.say('Mixing the sound', null);
  const silence = `${out}.silence.wav`;
  const effects = `${out}.effects.json`;
  // How far the flight sits under the music, in LU: below it, or 8 above. Alone, neither.
  const under = !m.music ? 0 : m.level === 'lead' ? 7 : -8;
  // The skill sets an effect beside a flight that is under the music: louder flight, louder effect.
  const lift = Math.max(0, -under);
  if (m.effects.length)
    writeFileSync(effects, JSON.stringify(m.effects.map((e) => ({ ...e, gain: e.gain + lift }))));
  if (!m.music)
    await run(t.ffmpeg, [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'],
      ...['-t', '1', silence],
    ]);
  try {
    await music(
      t,
      python,
      'aerial.py',
      [
        'mix',
        picture,
        m.music ?? silence,
        '--out',
        out,
        ...['--game-under', String(under)],
        ...(under > 0 ? [] : ['--voice-up', '0', '--music-duck', '6']),
        ...(m.effects.length ? ['--sfx', effects] : []),
        ...(m.voices.length
          ? ['--voice', m.voices.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(',')]
          : []),
      ],
      step,
    );
  } finally {
    rmSync(silence, { force: true });
    rmSync(effects, { force: true });
  }
}
