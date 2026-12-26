import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runPython, type Python } from './music';
import { run } from './run';
import { script, scriptEnv, type Step, type Tools } from './prepare';

/** A line where it is on the film, with its voice. As the skill's cues.json. */
export interface Cue {
  readonly id: string;
  readonly at: number;
  readonly end: number;
  readonly file: string;
  readonly text: string;
}
/** Gives lines a voice: `<id>.mp3` for each. Their words go to Microsoft's voices. Returns how long each lasts. */
export async function speakLines(
  t: Tools,
  python: Python,
  out: string,
  voice: string,
  lines: readonly { readonly id: string; readonly text: string }[],
  step: Step,
): Promise<Record<string, number>> {
  step.say(lines.length === 1 ? 'Speaking 1 line' : `Speaking ${lines.length} lines`, null);
  const file = join(out, 'to-speak.json');
  writeFileSync(file, JSON.stringify({ voice, rate: '-4%', lines }, null, 2));
  try {
    await runPython(t, python, script(t, 'narrate.py'), ['tts', file, '--out', out], step);
  } finally {
    rmSync(file, { force: true });
  }
  const cues = JSON.parse(readFileSync(join(out, 'cues.json'), 'utf8')) as {
    id: string;
    dur: number;
  }[];
  return Object.fromEntries(cues.map((c) => [c.id, c.dur]));
}
/** Lays the voice on a film, whose sound steps back under it. The picture is copied as it is. */
export async function mixVoice(
  t: Tools,
  python: Python,
  video: string,
  cues: readonly Cue[],
  out: string,
  step: Step,
): Promise<void> {
  step.say('Adding the voice', null);
  const file = `${out}.cues.json`;
  writeFileSync(file, JSON.stringify(cues));
  try {
    await runPython(t, python, script(t, 'narrate.py'), ['mix', video, file, '--out', out], step);
  } finally {
    rmSync(file, { force: true });
  }
}
/** ffmpeg reads `%` and a backslash in a text as the start of a command, and then draws none of it. */
export const drawn = (text: string): string => text.replace(/[\\%]/g, '\\$&');

/** Writes words on the picture, which is encoded again. The sound is copied. */
export async function burnCaptions(
  t: Tools,
  video: string,
  items: readonly { readonly from: number; readonly to: number; readonly text: string }[],
  out: string,
  step: Step,
): Promise<void> {
  step.say('Writing the captions on the picture', null);
  const file = `${out}.captions.json`;
  writeFileSync(file, JSON.stringify({ items: items.map((c) => ({ ...c, text: drawn(c.text) })) }));
  try {
    await run(process.execPath, [script(t, 'captions.mjs'), video, file, '--out', out], {
      env: scriptEnv(t, false),
      signal: step.signal,
    });
  } finally {
    rmSync(file, { force: true });
    rmSync(join(dirname(out), '.captions'), { recursive: true, force: true });
  }
}
