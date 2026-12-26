import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { ScoreSpec, Terms } from '@flight-studio/core';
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
/**
 * A track the user chose, cut to the length of the film. `terms` for a file of their own; `whole` plays it from
 * its start without a join, and fades out.
 */
export async function fitTrack(
  t: Tools,
  python: Python,
  track: string,
  out: string,
  { seconds, terms, whole }: { seconds: number; terms: Terms | null; whole: boolean },
  step: Step,
): Promise<void> {
  step.say('Fitting the music to the film', null);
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
      ...(whole ? ['--phrases', '0-end'] : []),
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
