import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  FILM_SHEET,
  layout,
  shownAt,
  THUMB,
  type CameraChanges,
  type Cut,
  type Placed,
} from '@flight-studio/core';
import { run, type RunOptions } from './run';

export interface Tools {
  readonly ffmpeg: string;
  readonly ffprobe: string;
  readonly skills: string;
  readonly encoder: string;
}
export interface Step {
  readonly signal: AbortSignal;
  readonly say: (text: string, progress: number | null) => void;
}

/** Seconds between thumbnails: at most 400 of them, whatever the flight's length. */
export const thumbEvery = (seconds: number): number => Math.max(1, Math.ceil(seconds / THUMB.max));

export async function duration(t: Pick<Tools, 'ffprobe'>, file: string): Promise<number> {
  const s = Number(
    (
      await run(t.ffprobe, [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'csv=p=0',
        file,
      ])
    ).trim(),
  );
  if (!Number.isFinite(s)) {
    // A recording that was cut off has no length written in it: its last picture tells.
    const last = (
      await run(t.ffprobe, [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'packet=pts_time',
        '-of',
        'csv=p=0',
        file,
      ])
    )
      .trim()
      .split(/\r?\n/)
      .map((l) => parseFloat(l))
      .filter(Number.isFinite);
    if (last.length > 1) return Math.max(...last.slice(-60));
    throw new Error('This video has no readable length');
  }
  return s;
}

/** The length a video gives at once. A recording that was cut off gives none. */
export async function quickLength(t: Pick<Tools, 'ffprobe'>, file: string): Promise<number | null> {
  const args = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file];
  const s = Number((await run(t.ffprobe, args, { signal: AbortSignal.timeout(5000) })).trim());
  return Number.isFinite(s) && s > 0 ? s : null;
}

export const encode = (t: Tools, q: number) =>
  t.encoder === 'h264_nvenc'
    ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', String(q)]
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q)];

/** ffmpeg's -progress lines as a share of the whole. */
export const progressOf = (line: string, seconds: number): number | null => {
  const us = /^out_time_us=(\d+)/.exec(line)?.[1];
  return us && seconds > 0 ? Math.min(1, Number(us) / 1e6 / seconds) : null;
};

/** The product whose colours the studio scripts use. They need one, even when it is not shown. */
export const scriptEnv = (t: Tools, app: boolean): Record<string, string> => ({
  FFMPEG: t.ffmpeg,
  FFPROBE: t.ffprobe,
  MEDIA_PRODUCT: app ? 'remote-cockpit' : 'shot-director',
});
export const script = (t: Tools, name: string): string => join(t.skills, 'studio', 'scripts', name);

/** Makes a take's segment with the studio skill: `compose` when the app was filmed too, else `import`. */
export async function makeSegment(
  t: Tools,
  flight: string,
  take: string,
  audioOffset: number,
  step: Step,
): Promise<void> {
  const folder = join(flight, 'video', take);
  const env = scriptEnv(t, existsSync(join(folder, 'app.mkv')));
  const node = (args: string[], more: RunOptions = {}) =>
    run(process.execPath, args, { env, signal: step.signal, cwd: flight, ...more });
  if (existsSync(join(folder, 'app.mkv'))) {
    step.say('Joining the game, its sound and the app', null);
    const { readdirSync } = await import('node:fs');
    // compose does every take of a flight: the others are left out, so one new take costs one take.
    const others = readdirSync(join(flight, 'video')).filter((d) => d !== take);
    await node([
      script(t, 'compose.mjs'),
      flight,
      ...(others.length ? ['--skip', others.join(',')] : []),
      '--out',
      join(flight, 'studio', 'preview.mp4'),
    ]);
    rmSync(join(flight, 'studio', 'preview.mp4'), { force: true });
  } else {
    let wav = join(folder, 'game.wav');
    if (existsSync(wav)) {
      step.say('Mending gaps in the sound', null);
      await node([script(t, 'dropouts.mjs'), wav, '--fix']);
      const fixed = join(folder, 'game.fixed.wav');
      if (existsSync(fixed)) wav = fixed;
    }
    const joined = join(flight, 'studio', `${take}.join.mkv`);
    const seconds = await duration(t, join(folder, 'game.mkv'));
    try {
      // Always written again, even without sound: a recording that was cut off gets its length back.
      step.say('Joining the picture and the sound', null);
      const sound = existsSync(wav)
        ? ['-itsoffset', String(audioOffset), '-i', wav, '-map', '0:v', '-map', '1:a']
        : [];
      await run(
        t.ffmpeg,
        [
          '-v',
          'error',
          '-y',
          '-i',
          join(folder, 'game.mkv'),
          ...sound,
          '-c',
          'copy',
          '-t',
          String(seconds),
          joined,
        ],
        { signal: step.signal },
      );
      step.say('Making the editing copy', null);
      await node([script(t, 'import.mjs'), flight, joined, '--name', take]);
    } finally {
      rmSync(joined, { force: true });
    }
  }
  if (!existsSync(join(flight, 'segments', `${take}.game.mp4`)))
    throw new Error(`The editing copy of ${take} was not made`);
}

export interface TakeFiles {
  readonly seconds: number;
  readonly every: number;
  readonly count: number;
}

/** The light copies the page shows: a small video that seeks at once, one sheet of thumbnails, the waveform. One pass. */
export async function makePreviews(
  t: Tools,
  flight: string,
  take: string,
  step: Step,
): Promise<TakeFiles> {
  const src = join(flight, 'segments', `${take}.game.mp4`);
  const dir = join(flight, 'studio', 'takes');
  mkdirSync(dir, { recursive: true });
  const seconds = await duration(t, src);
  const every = thumbEvery(seconds);
  const count = Math.max(1, Math.ceil(seconds / every));
  const rows = Math.ceil(count / THUMB.columns);
  step.say('Making the preview and thumbnails', 0);
  await run(
    t.ffmpeg,
    [
      '-v',
      'error',
      '-y',
      '-progress',
      'pipe:1',
      ...(t.encoder === 'h264_nvenc' ? ['-hwaccel', 'auto'] : []),
      '-i',
      src,
      '-filter_complex',
      `[0:v]split[a][b];[a]scale=854:480[proxy];[b]select='isnan(prev_selected_t)+gte(t-prev_selected_t,${every}-0.001)',scale=${THUMB.w}:${THUMB.h},tile=${THUMB.columns}x${rows}[sheet];` +
        `[0:a]asplit[pa][wa];[wa]showwavespic=s=4000x100:split_channels=0:colors=white:scale=sqrt[wave]`,
      '-map',
      '[proxy]',
      '-map',
      '[pa]',
      ...encode(t, 28),
      '-pix_fmt',
      'yuv420p',
      '-g',
      '15',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-movflags',
      '+faststart',
      join(dir, `${take}.proxy.mp4`),
      '-map',
      '[sheet]',
      '-frames:v',
      '1',
      '-q:v',
      '4',
      '-update',
      '1',
      join(dir, `${take}.thumbs.jpg`),
      '-map',
      '[wave]',
      '-frames:v',
      '1',
      '-update',
      '1',
      join(dir, `${take}.wave.png`),
    ],
    {
      signal: step.signal,
      onLine: (l) => {
        const p = progressOf(l, seconds);
        if (p !== null) step.say('Making the preview and thumbnails', p);
      },
    },
  );
  return { seconds, every, count };
}

/** Finds the simulator's camera changes once; the edit engine reads the same file later. */
export async function findCuts(
  t: Tools,
  flight: string,
  take: string,
  step: Step,
): Promise<number[]> {
  step.say('Finding the camera changes', null);
  const file = join(flight, 'segments', `${take}.game.mp4`);
  const code = `const m = await import(${JSON.stringify(pathToFileURL(script(t, 'ff.mjs')).href)}); m.sceneCuts(process.argv[1]);`;
  await run(process.execPath, ['--input-type=module', '-e', code, file], {
    env: scriptEnv(t, false),
    signal: step.signal,
  });
  return (JSON.parse(readFileSync(`${file}.cuts.json`, 'utf8')) as { cuts: number[] }).cuts;
}

export async function findSpeech(
  t: Tools,
  flight: string,
  take: string,
  model: string,
  step: Step,
): Promise<void> {
  step.say('Listening for spoken lines', null);
  const out = join(flight, 'studio', 'takes', `${take}.speech.srt`);
  await run(
    process.execPath,
    [
      script(t, 'speech.mjs'),
      join(flight, 'segments', `${take}.game.mp4`),
      '--out',
      out,
      '--model',
      model,
    ],
    { env: scriptEnv(t, false), signal: step.signal, cwd: flight },
  );
}

const FONT = process.platform === 'win32' ? "fontfile='C\\:/Windows/Fonts/consola.ttf':" : '';

/**
 * Sheets of frames for Claude to look at, each frame stamped with its time in the take. Never more than
 * `max` sheets of 30, so a long flight costs no more to look at than a short one.
 */
export async function contactSheets(
  t: Tools,
  flight: string,
  take: string,
  seconds: number,
  max: number,
  step: Step,
): Promise<{ files: string[]; every: number }> {
  const every = Math.max(4, Math.ceil(seconds / (max * 30)));
  const sheets = Math.max(1, Math.ceil(seconds / every / 30));
  const dir = join(flight, 'studio', 'sheets');
  mkdirSync(dir, { recursive: true });
  step.say('Making contact sheets for Claude', null);
  await run(
    t.ffmpeg,
    [
      '-v',
      'error',
      '-y',
      // The preview copy has a whole picture every half second: reading only those takes a third of the time.
      '-skip_frame',
      'nokey',
      '-i',
      join(flight, 'studio', 'takes', `${take}.proxy.mp4`),
      '-an',
      '-vf',
      `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${every}-0.001)',scale=320:180,drawtext=${FONT}text='%{pts\\:flt}':x=5:y=5:fontsize=20:fontcolor=yellow:box=1:boxcolor=black,tile=6x5`,
      '-fps_mode',
      'passthrough',
      '-frames:v',
      String(sheets),
      '-q:v',
      '4',
      join(dir, `${take}-%d.jpg`),
    ],
    { signal: step.signal },
  );
  return {
    files: Array.from({ length: sheets }, (_, i) => `studio/sheets/${take}-${i + 1}.jpg`).filter(
      (f) => existsSync(join(flight, f)),
    ),
    every,
  };
}

const FRAMES = 30;
const FILM_SHEETS = 4;
/** Moments of a clip that show what is in it: evenly apart, or one of each shot of an opening or an end screen. */
const momentsIn = (p: Placed, each: number): number[] =>
  (p.id === 'intro' || p.id === 'outro') && p.parts.length > 1
    ? p.parts.map((x) => (x.from + x.to) / 2)
    : Array.from({ length: each }, (_, i) => p.from + ((p.to - p.from) * (i + 0.5)) / each);
/** Where to look at a cut: up to three frames of every clip, in the order of the film. */
export function filmFrames(
  cut: Cut,
  camera: CameraChanges,
): { seg: string; at: number; label: string }[] {
  // What the film leaves out has no picture in it.
  const all = layout(cut, camera).filter((p) => p.parts.length);
  const each = Math.max(1, Math.min(3, Math.floor((FRAMES * FILM_SHEETS) / all.length)));
  return all.flatMap((p) =>
    momentsIn(p, each).flatMap((film) => {
      const shown = shownAt(p, film);
      if (!shown) return [];
      // Stamped by a filter with a language of its own: letters and digits only.
      return [{ ...shown, label: `${p.id.replace(/[^\w-]/g, '')} ${Math.round(film)}s` }];
    }),
  );
}
/**
 * The film as it is cut, in pictures, for the critic: each frame stamped with its clip and its second of the
 * film. Made from the preview copies, so nothing is rendered.
 */
export async function filmSheets(
  t: Tools,
  flight: string,
  cut: Cut,
  camera: CameraChanges,
  step: Step,
): Promise<string[]> {
  const dir = join(flight, 'studio', 'sheets');
  mkdirSync(dir, { recursive: true });
  for (const n of readdirSync(dir))
    if (n.startsWith(FILM_SHEET)) rmSync(join(dir, n), { force: true });
  const frames = filmFrames(cut, camera).filter((f) =>
    existsSync(join(flight, 'studio', 'takes', `${f.seg}.proxy.mp4`)),
  );
  const files: string[] = [];
  for (let n = 0; n * FRAMES < frames.length; n++) {
    step.say('Making pictures of the cut for Claude', null);
    const of = frames.slice(n * FRAMES, (n + 1) * FRAMES);
    const file = `studio/sheets/${FILM_SHEET}${n + 1}.jpg`;
    await run(
      t.ffmpeg,
      [
        '-v',
        'error',
        '-y',
        ...of.flatMap((f) => [
          '-ss',
          f.at.toFixed(2),
          '-i',
          join(flight, 'studio', 'takes', `${f.seg}.proxy.mp4`),
        ]),
        '-filter_complex',
        [
          ...of.map(
            (f, i) =>
              `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=320:180,setsar=1,drawtext=${FONT}text='${f.label}':x=5:y=5:fontsize=20:fontcolor=yellow:box=1:boxcolor=black[f${i}]`,
          ),
          `${of.map((_, i) => `[f${i}]`).join('')}concat=n=${of.length}:v=1:a=0,tile=6x5[out]`,
        ].join(';'),
        '-map',
        '[out]',
        '-frames:v',
        '1',
        '-q:v',
        '4',
        '-update',
        '1',
        join(flight, file),
      ],
      { signal: step.signal },
    );
    if (existsSync(join(flight, file))) files.push(file);
  }
  return files;
}

/** The edit engine's verdict on a cut file: its plan, or a rejection with its own words. */
export const planCut = (
  t: Tools,
  flight: string,
  file: string,
  app: boolean,
  signal: AbortSignal,
): Promise<string> =>
  run(
    process.execPath,
    [script(t, 'edit.mjs'), flight, file, '--plan', '--out', join(flight, 'studio', 'plan.mp4')],
    { env: scriptEnv(t, app), cwd: flight, signal },
  );

/** Renders to a new file, moved into place only when whole: a stopped render never harms the last film. */
export async function renderCut(
  t: Tools,
  flight: string,
  file: string,
  out: string,
  clips: number,
  app: boolean,
  step: Step,
): Promise<string> {
  let done = 0;
  const log = await run(process.execPath, [script(t, 'edit.mjs'), flight, file, '--out', out], {
    env: scriptEnv(t, app),
    cwd: flight,
    signal: step.signal,
    onLine: (l) => {
      if (l.startsWith('encoded clip')) {
        done++;
        step.say(`Clip ${done} of about ${clips}`, Math.min(0.98, done / clips));
      }
    },
  });
  writeFileSync(join(flight, 'studio', 'render.log'), log);
  return log;
}
