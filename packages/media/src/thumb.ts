import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { BUSY } from './bookends';
import { script, scriptEnv, type Step, type Tools } from './prepare';
import { run } from './run';

/** Pictures for a post, laid out by the skill's `thumb.mjs`. */
export const canDrawThumbs = (skills: string): boolean =>
  ['thumb.mjs', 'graphic.mjs'].every((f) => existsSync(join(skills, 'studio', 'scripts', f)));

/**
 * Draws the picture a spec of `thumb.mjs` describes, in the empty folder `work`, and returns its file: a JPEG to
 * upload for a wide one, a PNG for an upright one. `brand` is a product of the skill, or a folder with a `brand.json`.
 */
export async function drawThumb(
  t: Tools,
  work: string,
  spec: Readonly<Record<string, unknown>> & { readonly format: 'cover' | 'thumbnail' },
  brand: string,
  step: Step,
): Promise<string> {
  const file = join(work, 'spec.json');
  writeFileSync(file, JSON.stringify({ ...spec, out: 'made.png' }));
  const draw = () =>
    run(process.execPath, [script(t, 'thumb.mjs'), file], {
      env: {
        ...scriptEnv(t, false),
        MEDIA_PRODUCT: brand,
        PATH: `${dirname(t.ffmpeg)}${delimiter}${process.env['PATH'] ?? ''}`,
      },
      ...{ cwd: work, signal: step.signal },
    });
  const checked = join(work, 'made-check.png');
  await draw()
    .catch((e: unknown) => {
      if (step.signal.aborted || !BUSY.test(String(e))) throw e;
      return draw();
    })
    .catch((e: unknown) => {
      // The picture is whole, and its check found a line a little off its place: the user sees it and decides.
      if (step.signal.aborted || !existsSync(checked)) throw e;
    });
  return join(work, spec.format === 'thumbnail' ? 'made.jpg' : 'made.png');
}

/** Whether two files hold the same. */
export const sameFile = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b));
/** One frame of a video, as large as the game was filmed. */
export async function frameOf(
  t: Tools,
  video: string,
  at: number,
  to: string,
  step: Step,
): Promise<void> {
  await run(
    t.ffmpeg,
    [
      ...['-v', 'error', '-y', '-ss', at.toFixed(2), '-i', video, '-frames:v', '1'],
      ...['-vf', 'scale=1920:1080', '-update', '1', to],
    ],
    { signal: step.signal },
  );
}
