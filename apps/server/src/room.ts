import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  cameraOf,
  filmBytes,
  filmSeconds,
  roomState,
  prepareNeed,
  renderNeed,
  type Footage,
  type Need,
  type RoomState,
} from '@flight-studio/core';
import { quickLength } from '@flight-studio/media';
import { cameAlong, comesAlong, type FolderCut } from './bring-cut';
import type { Config } from './config';
import { disk, readTree } from './disk';
import type { Flights } from './flights';
import { Refused } from './refused';

export const sizeOf = (f: string): Promise<number> =>
  stat(f).then(
    (s) => s.size,
    () => 0,
  );
const gb = (n: number) => `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`;

/** How long a video is, when it says so at once: never by reading through it. */
export async function lengthOf(config: Config, file: string): Promise<number | null> {
  try {
    return await quickLength(config.tools, file);
  } catch {
    return null;
  }
}

/** Footage that is a finished segment already: only its preview is made. */
const finished = (seconds: number | null, game: number): Footage => ({
  ...{ seconds, game, sound: 0, app: false },
  ...{ recorded: false, mended: false, copied: true },
});
/** What comes along with a cut: bytes to copy from another disk, its pictures (always copied), its previews. */
export async function needAlong(
  config: Config,
  from: FolderCut,
  takes: readonly string[],
): Promise<{ copy: number; pictures: number; footage: Footage[] }> {
  const here = await disk.device(config.library);
  const along = comesAlong(from, takes);
  let copy = 0;
  const footage: Footage[] = [];
  for (const files of along.segments) {
    for (const f of files) if ((await disk.device(f)) !== here) copy += await sizeOf(f);
    const [game = ''] = files;
    footage.push(finished(await lengthOf(config, game), await sizeOf(game)));
  }
  let pictures = 0;
  for (const f of along.pictures) pictures += await sizeOf(f);
  return { copy, pictures, footage };
}
/** Refuses a cut whose footage and pictures can't fit, before anything of the flight is changed. */
export async function checkAlong(
  config: Config,
  from: FolderCut,
  takes: readonly string[],
): Promise<void> {
  const { copy, pictures, footage } = await needAlong(config, from, takes);
  const need = { sure: copy + pictures, ...prepareNeed(footage) };
  const { free, state } = await roomFor(config, need);
  if (state === 'no') throw noRoom(config, 'bring this cut in', need, free);
}

/** What preparing a flight will write. `asked`: takes whose editing files were removed are made again too. */
export async function needToPrepare(
  config: Config,
  flights: Flights,
  id: string,
  asked: boolean,
): Promise<Need> {
  const dir = flights.folder(id);
  const waiting = flights.copies(dir);
  let sure = 0;
  for (const c of waiting) if (!(await sizeOf(join(dir, c.to)))) sure += await sizeOf(c.from);
  const footage: Footage[] = [];
  const along = new Set(cameAlong(dir).segments);
  for (const t of flights.takes(id)) {
    if (t.ready || (t.freed && !asked)) continue;
    if (along.has(t.seg)) {
      const to = `segments/${t.seg}.game.mp4`;
      const here = join(dir, to);
      const file = (await sizeOf(here)) ? here : waiting.find((c) => c.to === to)?.from;
      if (file) footage.push(finished(await lengthOf(config, file), await sizeOf(file)));
      continue;
    }
    /** A file of the take, here or still on its disk. */
    const at = async (name: string) =>
      (await sizeOf(join(dir, 'video', t.seg, name))) ||
      (await sizeOf(
        waiting.find((c) => c.to.replaceAll('\\', '/') === `video/${t.seg}/${name}`)?.from ?? '',
      ));
    const source =
      flights.source(dir, t.seg) ??
      waiting.find((c) => c.take === t.seg && /^studio[\\/]source[\\/]/.test(c.to))?.from;
    const video = source ?? join(dir, 'video', t.seg, 'game.mkv');
    const game = source ? await sizeOf(source) : await at('game.mkv');
    if (!game) continue;
    footage.push({
      seconds: t.seconds || (await lengthOf(config, video)),
      game,
      sound: await at('game.wav'),
      app: (await at('app.mkv')) > 0,
      recorded: !source,
      mended: (await at('game-fixed.mkv')) > 0,
      copied:
        (await stat(join(dir, 'studio', 'takes', `${t.seg}.copied`)).catch(() => null)) !== null,
    });
  }
  return { sure, ...prepareNeed(footage) };
}
async function needToRender(flights: Flights, id: string): Promise<Need> {
  const cut = flights.cut(id);
  const seconds = cut ? filmSeconds(cut, cameraOf(flights.takes(id))) : 0;
  // The last render's working files are written over.
  const { files } = await readTree(join(flights.folder(id), 'edit'));
  const need = renderNeed(
    seconds,
    files.reduce((n, f) => n + f.bytes, 0),
  );
  // With something laid on it, the picture is kept, and there may be one more on the way to the film.
  return flights.laidOn(id) ? { ...need, guess: need.guess + 2 * filmBytes(seconds) } : need;
}

export const roomFor = async (
  config: Config,
  need: Need,
): Promise<{ free: number | null; state: RoomState }> => {
  const free = await disk.free(config.library);
  return { free, state: roomState(free, need) };
};
/** Refuses work that can't fit, before it starts rather than half way. */
export async function checkRoom(
  config: Config,
  flights: Flights,
  id: string,
  what: 'prepare' | 'render',
  asked = false,
): Promise<void> {
  const need =
    what === 'prepare'
      ? await needToPrepare(config, flights, id, asked)
      : await needToRender(flights, id);
  const { free, state } = await roomFor(config, need);
  if (state === 'no')
    throw noRoom(
      config,
      what === 'prepare' ? 'prepare this flight' : 'render this film',
      need,
      free,
    );
}
export const noRoom = (config: Config, what: string, need: Need, free: number | null): Refused =>
  new Refused(
    507,
    `There isn’t enough space on ${disk.name(config.library)} to ${what}. It needs about ${gb(need.sure + need.guess)}, and ${gb(free ?? 0)} are free. Free up space on the Storage page, or empty the Recycle Bin.`,
  );
