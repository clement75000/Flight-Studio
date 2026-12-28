import { existsSync, readdirSync, rmSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { script, scriptEnv, type Step, type Tools } from './prepare';
import { run } from './run';

/** The script that makes openings and end screens came later than the other media skills. */
export const hasBookends = (skills: string): boolean =>
  existsSync(join(skills, 'studio', 'scripts', 'bookends.mjs'));

/** What a run of the script said. */
export interface Built {
  /** Shots in which the simulator held a frame, so that they look as if they lag: which list, and which of it. */
  readonly laggy: readonly { readonly of: 'opener' | 'outro'; readonly shot: number }[];
  /** How long each segment is. */
  readonly seconds: { readonly opener?: number; readonly outro?: number };
}
export function readBuilt(log: string): Built {
  const laggy: { of: 'opener' | 'outro'; shot: number }[] = [];
  const count = { opener: 0, outro: 0 };
  const seconds: { opener?: number; outro?: number } = {};
  for (const l of log.split(/\r?\n/)) {
    const shot = /^(opener|outro) \S+ [\d.]+-[\d.]+: /.exec(l)?.[1];
    if (shot === 'opener' || shot === 'outro') {
      if (l.includes('looks laggy')) laggy.push({ of: shot, shot: count[shot] });
      count[shot]++;
    }
    const [, name, length] = /^segments\/(opener|outro)\.mp4: ([\d.]+) s/.exec(l) ?? [];
    if (name === 'opener' || name === 'outro')
      seconds[name] = Math.floor(Number(length) * 100) / 100;
  }
  return { laggy, seconds };
}

/** What `graphic.mjs` says when the browser did not keep up. The same page comes out well the next time. */
export const BUSY = /frames still bad|gave up after \d+ relaunches/;

/**
 * Makes the opening and the end screen that `spec` describes, in the folder `project`: its `segments` holds the
 * footage, and gets the result. `still` makes only pictures of the pages. `brand` is a product of the skill, or a
 * folder with a `brand.json`.
 */
export async function buildBookends(
  t: Tools,
  project: string,
  spec: string,
  { still, brand }: { still: boolean; brand: string },
  step: Step,
): Promise<Built> {
  const make = () =>
    run(
      process.execPath,
      [script(t, 'bookends.mjs'), project, spec, ...(still ? ['--still'] : [])],
      {
        env: {
          ...scriptEnv(t, false),
          MEDIA_PRODUCT: brand,
          // The page renderer looks for ffmpeg on the PATH only.
          PATH: `${dirname(t.ffmpeg)}${delimiter}${process.env['PATH'] ?? ''}`,
        },
        cwd: project,
        signal: step.signal,
      },
    );
  try {
    return readBuilt(
      await make().catch((e: unknown) => {
        // On a busy PC the browser that draws the pages hands back unfinished pictures, or none at all.
        if (step.signal.aborted || !BUSY.test(String(e))) throw e;
        step.say('The PC is busy: drawing the pages once more', null);
        return make();
      }),
    );
  } finally {
    // A run that fails leaves the pieces of its moving pages, 60 MB each.
    const pages = join(project, 'package', 'bookends');
    if (existsSync(pages))
      for (const name of readdirSync(pages))
        if (/^(title|outro)\.mov\.part\d+\.mov$/.test(name))
          rmSync(join(pages, name), { force: true });
  }
}
