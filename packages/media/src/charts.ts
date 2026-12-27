import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fetchedSchema, type Fetched } from '@flight-studio/core';
import { script, scriptEnv, type Step, type Tools } from './prepare';
import { run } from './run';

/** The scripts that download charts and draw on them came with the media skills one after the other. */
export const hasChartSkill = (skills: string): boolean =>
  ['charts.mjs', 'chart.mjs'].every((f) => existsSync(join(skills, 'studio', 'scripts', f)));

/** A chart to download: `name` is the name of its files. */
export interface Wanted {
  readonly name: string;
  readonly url: string;
}

/** `chart.mjs` looks for ffprobe on the PATH only. */
const env = (t: Tools): Record<string, string> => ({
  ...scriptEnv(t, false),
  PATH: `${dirname(t.ffmpeg)}${delimiter}${process.env['PATH'] ?? ''}`,
});
const node = (
  t: Tools,
  flight: string,
  name: string,
  args: readonly string[],
  step: Step,
  input = '',
) =>
  run(process.execPath, [script(t, name), ...args], {
    ...{ env: env(t), cwd: flight, signal: step.signal, input },
  });

/** Downloads charts into the flight's `assets/`. The links are handed over directly: they are written nowhere. */
export async function fetchCharts(
  t: Tools,
  flight: string,
  list: readonly Wanted[],
  step: Step,
): Promise<Fetched[]> {
  step.say(list.length === 1 ? 'Downloading a chart' : `Downloading ${list.length} charts`, null);
  let out = '';
  // None could be fetched: the script ends with an error, and still says why for each.
  await run(process.execPath, [script(t, 'charts.mjs'), 'fetch', flight, '-'], {
    ...{ env: env(t), cwd: flight, signal: step.signal },
    input: JSON.stringify(list),
    onLine: (l) => {
      if (l.startsWith('[')) out = l;
    },
  }).catch((e: unknown) => {
    if (step.signal.aborted || !out) throw e;
  });
  return fetchedSchema.parse(JSON.parse(out));
}
/** A picture of one page of a chart. Returns how many pages there are. */
export async function chartPicture(
  t: Tools,
  flight: string,
  file: string,
  out: string,
  page: number,
  step: Step,
): Promise<number> {
  mkdirSync(dirname(out), { recursive: true });
  const said = await node(
    t,
    flight,
    'charts.mjs',
    ['picture', file, out, '--page', String(page)],
    step,
  );
  return Number((JSON.parse(said) as { pages?: number }).pages) || 1;
}

/** The chart or a part of it, under lines numbered in its own pixels, to read points off. */
export async function chartGrid(
  t: Tools,
  flight: string,
  picture: string,
  o: { readonly area: string; readonly scale: number; readonly out: string },
  step: Step,
): Promise<void> {
  const raw = join(flight, 'studio', 'sheets', '_chart-grid.png');
  mkdirSync(dirname(raw), { recursive: true });
  try {
    const args = ['grid', picture, ...(o.area ? [o.area] : []), '--scale', String(o.scale)];
    await node(t, flight, 'chart.mjs', [...args, '--out', raw], step);
    await toJpeg(t, raw, o.out, '', step);
  } finally {
    rmSync(raw, { force: true });
  }
}
/** A picture as Claude looks at it: no larger than it can see. */
export const toJpeg = (t: Tools, from: string, to: string, crop: string, step: Step) =>
  run(
    t.ffmpeg,
    [
      ...['-v', 'error', '-y', '-i', from, '-vf'],
      `${crop ? `crop=${crop},` : ''}scale='min(1800,iw)':'min(1800,ih)':force_original_aspect_ratio=decrease`,
      ...['-q:v', '3', '-frames:v', '1', '-update', '1', to],
    ],
    { signal: step.signal },
  );

/** What `chart.mjs` draws, in pixels of the whole chart. */
export interface ChartDrawing {
  readonly image: string;
  readonly out: string;
  readonly crop?: string;
  readonly route: readonly (readonly [number, number, string])[] | false;
  /** What the ring goes round: the runway's two ends, or the same point twice for a stand. */
  readonly runway: readonly [readonly [number, number], readonly [number, number]] | false;
}
/** Draws the flown route and the landing runway, or the ring round a stand. The drawing is kept beside the chart, as the skill keeps it. */
export async function drawChart(
  t: Tools,
  flight: string,
  name: string,
  drawing: ChartDrawing,
  step: Step,
): Promise<void> {
  const file = join(flight, 'assets', `${name}.chart.json`);
  writeFileSync(file, `${JSON.stringify(drawing, null, 1)}\n`);
  await node(t, flight, 'chart.mjs', [file], step);
}
export async function pictureSize(t: Tools, file: string): Promise<[number, number]> {
  const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height'];
  const [w = 0, h = 0] = (await run(t.ffprobe, [...args, '-of', 'csv=p=0', file]))
    .trim()
    .split(',')
    .map(Number);
  return [w, h];
}

export interface Frame {
  readonly seg: string;
  /** Seconds of the take's video. */
  readonly at: number;
  readonly from: 'game' | 'app';
  readonly out: string;
}
/**
 * Full-size pictures of the footage, to read small print on. `late`: how far into its own
 * recording the filmed app is when the game's begins. False for one that can't be made.
 */
export async function takeFrame(
  t: Tools,
  flight: string,
  f: Frame,
  late: number,
  step: Step,
): Promise<boolean> {
  const own = join(flight, 'video', f.seg, 'app.mkv');
  const [file, at] =
    f.from === 'game'
      ? [join(flight, 'segments', `${f.seg}.game.mp4`), f.at]
      : existsSync(own)
        ? [own, f.at + late]
        : [join(flight, 'segments', `${f.seg}.pip.mp4`), f.at];
  if (!existsSync(file)) return false;
  const to = join(flight, f.out);
  mkdirSync(dirname(to), { recursive: true });
  rmSync(to, { force: true });
  await run(
    t.ffmpeg,
    [
      ...['-v', 'error', '-y', '-ss', Math.max(0, at).toFixed(2), '-i', file],
      ...['-frames:v', '1', '-q:v', '3', '-update', '1', to],
    ],
    { signal: step.signal },
  ).catch((e: unknown) => {
    if (step.signal.aborted) throw e;
  });
  return existsSync(to);
}
