import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { madeAgain, SHORT_SHEET } from '@flight-studio/core';
import { run } from './run';
import { script, scriptEnv, type Step, type Tools } from './prepare';

/** Whether the skill draws captions with a small line and large type. Older ones had one plain line. */
export const drawsCaptions = (skills: string): boolean =>
  existsSync(join(skills, 'studio', 'scripts', 'short-caption.mjs'));

/** Removes the working files of `short.mjs`, by the names it gives them. */
export function clearShortWork(flight: string): void {
  const work = join(flight, 'edit', 'short');
  if (!existsSync(work)) return;
  for (const n of readdirSync(work))
    if (madeAgain(`edit/short/${n}`, new Set())) rmSync(join(work, n), { force: true });
}
/**
 * Pictures of the full clips of a Short, with a grid to read the aircraft's place on, for Claude. Returns them
 * by the place of their clip.
 */
export async function framingSheets(
  t: Tools,
  flight: string,
  file: string,
  name: string,
  step: Step,
): Promise<Map<number, string>> {
  clearShortWork(flight);
  await run(process.execPath, [script(t, 'short.mjs'), 'grid', flight, file], {
    ...{ env: scriptEnv(t, false), cwd: flight, signal: step.signal },
  });
  const work = join(flight, 'edit', 'short');
  mkdirSync(join(flight, 'studio', 'sheets'), { recursive: true });
  const out = new Map<number, string>();
  for (const n of readdirSync(work).sort()) {
    const clip = /^grid-(\d+)\.png$/.exec(n)?.[1];
    if (!clip) continue;
    const to = `studio/sheets/${SHORT_SHEET}${name}-${Number(clip) + 1}.jpg`;
    await run(
      t.ffmpeg,
      [
        ...['-v', 'error', '-y', '-i', join(work, n), '-vf', 'scale=800:-2'],
        ...['-q:v', '4', '-update', '1', join(flight, to)],
      ],
      { signal: step.signal },
    );
    out.set(Number(clip), to);
  }
  clearShortWork(flight);
  return out;
}
/** Returns when its last clip begins, as the script says it. */
export async function renderShort(
  t: Tools,
  flight: string,
  file: string,
  out: string,
  o: { readonly clips: number; readonly app: boolean; readonly name: string },
  step: Step,
): Promise<number | null> {
  const text = `Making “${o.name}”`;
  let done = 0;
  let last: number | null = null;
  step.say(text, 0);
  try {
    await run(process.execPath, [script(t, 'short.mjs'), flight, file, '--out', out], {
      ...{ env: scriptEnv(t, o.app), cwd: flight, signal: step.signal },
      onLine: (l) => {
        const at = /^at ([\d.]+) s: clip/.exec(l)?.[1];
        if (at) last = Number(at);
        if (/^clip \d+ .* s\) (full|split)$/.test(l))
          step.say(text, Math.min(0.95, ++done / (o.clips + 1)));
      },
    });
  } finally {
    clearShortWork(flight);
  }
  return last;
}
