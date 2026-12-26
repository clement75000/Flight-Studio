import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runPython, type Python } from './music';
import { Failed, run } from './run';
import { script, scriptEnv, type Step, type Tools } from './prepare';

/** A line where it is on the film, with its voice. As the skill's cues.json. */
export interface Cue {
  readonly id: string;
  readonly at: number;
  readonly end: number;
  readonly file: string;
  readonly text: string;
}
/** What went wrong with the online voices, in words for the user. Null when it was something else. */
export function voiceTrouble(message: string, text: string): string | null {
  if (/NoAudioReceived/.test(message))
    return `The voice could not speak “${text}”. Change that line and try again.`;
  if (/WSServerHandshakeError|SkewAdjustmentError/.test(message))
    return 'Microsoft’s voices refused the request. Check that the clock of this PC is right, and try again later.';
  // Python's own names, and Windows' numbers for a network that is not there.
  if (
    /aiohttp|getaddrinfo|Connection(Reset|Refused|Aborted)?Error|TimeoutError|WinError (121|10\d{3})\b/.test(
      message,
    )
  )
    return 'Microsoft’s voices can’t be reached. Check your internet connection and try again. Lines that have their voice are kept.';
  return null;
}
/** Gives a line a voice, `<id>.mp3`. Its words go to Microsoft's voices. Returns how long it lasts. */
export async function speakLine(
  t: Tools,
  python: Python,
  out: string,
  voice: string,
  line: { readonly id: string; readonly text: string },
  step: Step,
): Promise<number> {
  const file = join(out, 'to-speak.json');
  writeFileSync(file, JSON.stringify({ voice, rate: '-4%', lines: [line] }, null, 2));
  try {
    await runPython(t, python, script(t, 'narrate.py'), ['tts', file, '--out', out], step);
  } catch (e) {
    const why = e instanceof Failed && !step.signal.aborted && voiceTrouble(e.message, line.text);
    throw why ? new Failed(why, { cause: e }) : e;
  } finally {
    rmSync(file, { force: true });
  }
  const cues = JSON.parse(readFileSync(join(out, 'cues.json'), 'utf8')) as {
    dur: number;
  }[];
  const [cue] = cues;
  if (!cue)
    throw new Failed(`The voice could not speak “${line.text}”. Change that line and try again.`);
  return cue.dur;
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

/** The skill counts from the label above the box, which the app leaves out: its box is this much lower. */
const LABEL = 47;
/** Writes words on the picture, which is encoded again: `top` is where their box begins. The sound is copied. */
export async function burnCaptions(
  t: Tools,
  video: string,
  items: readonly { readonly from: number; readonly to: number; readonly text: string }[],
  top: number,
  out: string,
  step: Step,
): Promise<void> {
  step.say('Writing the captions on the picture', null);
  const file = `${out}.captions.json`;
  writeFileSync(
    file,
    JSON.stringify({ y: top - LABEL, items: items.map((c) => ({ ...c, text: drawn(c.text) })) }),
  );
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
