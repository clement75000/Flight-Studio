import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import {
  kindOfFile,
  madeAgain,
  preparedMarks,
  prepareNeed,
  type Again,
  type DeletePlan,
  type FlightSize,
  type FreePlan,
  type OpeningRoom,
  type Part,
  type Sizes,
  type StorageView,
} from '@flight-studio/core';
import { noBin, pretendBin, windowsBin, type Bin } from './bin';
import { cutOf } from './bring-cut';
import { readJson, type Config } from './config';
import { disk, readTree, type FileOf, type Tree } from './disk';
import type { Flights, Found } from './flights';
import type { Jobs } from './jobs';
import type { Recordings } from './recording';
import { Refused } from './refused';
import { lengthOf, needAlong, noRoom, roomFor, sizeOf } from './room';

type Going = FileOf & { readonly kind: Again };
interface Freeable {
  readonly files: readonly Going[];
  readonly leftovers: readonly Going[];
  /** Prepared takes, with their length. */
  readonly takes: Readonly<Record<string, number>>;
  readonly refused: string;
}
const CHANGED = 'The files of this flight changed since you looked. Look at the list again.';
const total = (l: readonly FileOf[]) => l.reduce((n, f) => n + f.bytes, 0);
const LINKED =
  'This flight’s folder holds a link to another place, so nothing is removed from it. Remove the link in File Explorer first.';

/** Footage and pictures that came with a cut (`bringCut`). Not made here, so never removed to free space. */
const alongSchema = z.object({ segments: z.array(z.string()), files: z.array(z.string()) });
function cameWithCut(root: string, files: readonly FileOf[]): z.infer<typeof alongSchema> | null {
  const name = 'studio/brought-in.json';
  if (!files.some((f) => f.path === name)) return { segments: [], files: [] };
  const r = alongSchema.safeParse(readJson(join(root, name)));
  return r.success ? r.data : null;
}

/** What can be removed from a flight and made again. Decides, and removes nothing. */
export async function freeable(flights: Flights, id: string, tree?: Tree): Promise<Freeable> {
  const root = flights.folder(id);
  const { files } = tree ?? (await readTree(root));
  const along = cameWithCut(root, files);
  const has = new Map(files.map((f) => [f.path, f.bytes]));
  const before = flights.freed(id)?.takes ?? {};
  const infos = flights.takes(id);
  const takes: Record<string, number> = {};
  const lost: string[] = [];
  for (const { seg, seconds } of infos) {
    if (along?.segments.includes(seg)) continue;
    // Without this mark its files weren't made here, or not to the end.
    if (!preparedMarks(seg).some((m) => has.has(m)) && !Object.hasOwn(before, seg)) continue;
    const source = files.some(
      (f) =>
        f.bytes > 0 &&
        /^studio\/source\/([\w.-]+)\.\w+$/.exec(f.path)?.[1] === seg &&
        !f.path.endsWith('.part'),
    );
    const game = Boolean(has.get(`video/${seg}/game.mkv`));
    const app = !has.has(`segments/${seg}.pip.mp4`) || Boolean(has.get(`video/${seg}/app.mkv`));
    if (source || (game && app)) takes[seg] = seconds;
    else lost.push(seg);
  }
  const known = new Set(Object.keys(takes));
  const parts = new Set(await wholeElsewhere(flights, root, files));
  const going = files.flatMap((f): Going[] => {
    const kind = madeAgain(f.path, known);
    // Another name of a file from elsewhere is not something made here, and removing it frees nothing.
    if (!kind || f.shared || f.again || along?.files.includes(f.path)) return [];
    return f.path.endsWith('.part') && !parts.has(f.path) ? [] : [{ ...f, kind }];
  });
  const first = lost[0];
  const refused = !along
    ? 'The list of what came with this flight’s cut can’t be read, so nothing is removed.'
    : first
      ? `The recording of ${first} is no longer in this flight, so its editing files could not be made again. Nothing is removed.`
      : '';
  return {
    files: going,
    leftovers: going.filter((f) => f.kind === 'leftovers'),
    takes,
    refused,
  };
}
/** Copies cut short whose original is still whole: only those can be copied again. */
async function wholeElsewhere(flights: Flights, root: string, files: readonly FileOf[]) {
  if (!files.some((f) => f.path.endsWith('.part'))) return [];
  const out: string[] = [];
  for (const c of flights.copies(root))
    if (await sizeOf(c.from)) out.push(`${c.to.replaceAll('\\', '/')}.part`);
  return out;
}

/** Whether every folder on the way to a file is a real one, and the file is still the one that was read. */
async function still(root: string, f: FileOf): Promise<boolean> {
  try {
    const names = f.path.split('/');
    for (let n = 0; n < names.length; n++)
      if (!(await lstat(join(root, ...names.slice(0, n)))).isDirectory()) return false;
    const s = await lstat(join(root, ...names), { bigint: true });
    return s.isFile() && `${s.dev}:${s.ino}` === f.key && Number(s.size) === f.bytes;
  } catch {
    return false;
  }
}
/** Removes exactly these files. Returns those that stayed. */
export async function removeFiles(root: string, files: readonly FileOf[]): Promise<FileOf[]> {
  const left: FileOf[] = [];
  for (const f of files)
    try {
      if (!(await still(root, f))) throw new Error('changed');
      await unlink(join(root, f.path));
    } catch {
      left.push(f);
    }
  return left;
}

/** What flights take on the disk, and the ways to take less: ADR 0008. */
export class Storage {
  private readonly known = new Map<string, { ended: number; at: number; sizes: Sizes }>();
  private readonly reading = new Map<string, Promise<Sizes>>();
  private readonly bin: Bin;
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly jobs: Jobs,
    private readonly recordings: Recordings,
    bin?: Bin,
  ) {
    this.bin =
      bin ??
      (config.mock ? pretendBin(config.data) : process.platform === 'win32' ? windowsBin : noBin);
  }

  // Sizes -------------------------------------------------------------------------------------------
  /** Read again only after work of the flight ended, or after ten minutes; never while recording. */
  private async sizes(id: string): Promise<Sizes | null> {
    const had = this.known.get(id);
    if (this.recordings.on) return had?.sizes ?? null;
    const ended = this.jobs.ended(id);
    if (had && (this.jobs.working(id) || (had.ended === ended && Date.now() - had.at < 600_000)))
      return had.sizes;
    let now = this.reading.get(id);
    if (!now) {
      now = this.measure(id).finally(() => this.reading.delete(id));
      this.reading.set(id, now);
    }
    const sizes = await now;
    this.known.set(id, { ended, at: Date.now(), sizes });
    return sizes;
  }
  private async measure(id: string): Promise<Sizes> {
    const tree = await readTree(this.flights.folder(id));
    const parts = {
      recordings: { own: 0, shared: 0 },
      editing: { own: 0, shared: 0 },
      films: { own: 0, shared: 0 },
      other: { own: 0, shared: 0 },
    } satisfies Record<string, Part>;
    const along = new Set(cameWithCut(this.flights.folder(id), tree.files)?.files);
    for (const f of tree.files)
      if (!f.again)
        parts[along.has(f.path) ? 'recordings' : kindOfFile(f.path)][f.shared ? 'shared' : 'own'] +=
          f.bytes;
    const free = await freeable(this.flights, id, tree);
    return { ...parts, freeable: free.refused ? 0 : total(free.files) };
  }
  async view(): Promise<StorageView> {
    const flights: FlightSize[] = [];
    // One flight after the other: this is never in a hurry.
    for (const id of this.flights.ids())
      try {
        const { title, at, freed } = this.flights.summary(id);
        flights.push({ id, title, at, freed, sizes: await this.sizes(id) });
      } catch {
        /* removed meanwhile */
      }
    return {
      disk: disk.name(this.config.library),
      free: await disk.free(this.config.library),
      recording: this.recordings.on,
      flights,
    };
  }

  // Removing ----------------------------------------------------------------------------------------
  /** Why nothing may be removed from a flight now, in words. */
  private busy(id: string): string {
    if (this.recordings.on) return 'A recording is running. Do this when it has ended.';
    if (this.jobs.working(id))
      return 'This flight has work that waits or runs. Let it finish, or stop it.';
    return '';
  }
  /** The flight's own folder, by its exact name, and not a link to somewhere else. */
  private async root(id: string): Promise<string> {
    if (!this.flights.ids().includes(id)) throw new Refused(404, 'There is no such flight.');
    const root = this.flights.folder(id);
    if (!(await lstat(root)).isDirectory()) throw new Refused(409, LINKED);
    return root;
  }
  /** Runs with every job and change kept away from the flight. */
  private async alone<T>(id: string, work: (root: string) => Promise<T>): Promise<T> {
    const why = this.busy(id);
    if (why) throw new Refused(409, why);
    const release = this.jobs.hold(id);
    try {
      return await work(await this.root(id));
    } finally {
      this.known.delete(id);
      release();
    }
  }

  private async look(id: string): Promise<Freeable & { plan: FreePlan }> {
    const free = await freeable(this.flights, id);
    const files = free.files.map(({ path, bytes, kind }) => ({ path, bytes, kind }));
    const list = files.map((f) => `${f.path}\n${f.bytes}\n`).join('');
    const refused = this.busy(id) || free.refused;
    return {
      ...free,
      plan: {
        files,
        bytes: total(free.files),
        stamp: createHash('sha256').update(list).digest('hex').slice(0, 16),
        refused,
      },
    };
  }
  async freePlan(id: string): Promise<FreePlan> {
    await this.root(id);
    return (await this.look(id)).plan;
  }
  /** Removes what was shown, and nothing when that changed. */
  free(id: string, stamp: string): Promise<{ bytes: number; left: number }> {
    return this.alone(id, async (root) => {
      const { files, takes, plan } = await this.look(id);
      // Its own hold is not work: only a missing recording refuses here.
      if (plan.refused) throw new Refused(409, plan.refused);
      if (plan.stamp !== stamp) throw new Refused(409, CHANGED);
      if (!files.length) throw new Refused(409, 'There is nothing to remove from this flight.');
      const had = this.flights.freed(id);
      const sheets = files.some((f) => f.kind === 'sheets');
      if (Object.keys(takes).length)
        // First: whatever happens next, these takes are not made again by themselves.
        this.flights.setFreed(id, {
          bytes:
            (had?.bytes ?? 0) +
            total(files.filter((f) => ['copies', 'previews', 'sheets'].includes(f.kind))),
          sheets: sheets || (had?.sheets ?? false),
          takes: { ...had?.takes, ...takes },
        });
      // Then what says that a take is ready, so that none looks whole without its files.
      const marks = new Set(Object.keys(takes).flatMap(preparedMarks));
      const kept = await removeFiles(
        root,
        files.filter((f) => marks.has(f.path)),
      );
      if (kept.length)
        throw new Refused(
          409,
          'Windows didn’t let go of the files of this flight. Try again in a moment.',
        );
      const left = await removeFiles(
        root,
        files.filter((f) => !marks.has(f.path)),
      );
      return { bytes: total(files) - total(left), left: left.length };
    });
  }

  /** The files of the recordings that have no whole original where they were opened from. */
  private async onlyHere(id: string, root: string, tree: Tree): Promise<string[]> {
    const { origin } = this.flights.meta(id);
    // A flight folder can come from elsewhere: what it says never makes this computer call another one.
    const local =
      origin && isAbsolute(origin) && !/^[\\/]{2}/.test(origin) ? resolve(origin) : null;
    let found: Found | null = null;
    try {
      if (local) found = this.flights.inspect(local);
    } catch {
      /* no longer there */
    }
    const along = new Set(cameWithCut(root, tree.files)?.files);
    const original = (path: string): string | null => {
      if (along.has(path)) {
        const there = local && join(local, path);
        // A segment with one file there has two names here.
        return there && !existsSync(there)
          ? there.replace(/(\.game)?\.mp4$/, (_, g) => (g ? '.mp4' : '.game.mp4'))
          : there;
      }
      const [, take = '', name = ''] = /^video\/([^/]+)\/([^/]+)$/.exec(path) ?? [];
      if (take) return local && join(local, 'video', take, name);
      const seg = /^studio\/source\/([^/]+)\.\w+$/.exec(path)?.[1];
      return found?.takes.find((t) => t.name === seg)?.file ?? null;
    };
    const home = await realpath(root);
    const out: string[] = [];
    for (const f of tree.files) {
      if (kindOfFile(f.path) !== 'recordings' && !along.has(f.path)) continue;
      // Made from the recording beside it by the skill.
      if (/^video\/[^/]+\/(game-fixed\.mkv|game\.fixed\.wav)$/.test(f.path)) continue;
      const from = original(f.path);
      try {
        if (!from) throw new Error('no original');
        const real = await realpath(from);
        const s = await stat(real);
        if (!s.isFile() || s.size !== f.bytes || real.startsWith(home + sep))
          throw new Error('not it');
      } catch {
        out.push(f.path);
      }
    }
    return out;
  }
  private async lookAll(id: string): Promise<{ plan: DeletePlan; bytes: number }> {
    const root = await this.root(id);
    const tree = await readTree(root);
    const once = tree.files.filter((f) => !f.again);
    const bytes = total(once);
    return {
      bytes,
      plan: {
        bytes: total(once.filter((f) => !f.shared)),
        shared: total(once.filter((f) => f.shared)),
        onlyHere: await this.onlyHere(id, root, tree),
        origin: this.flights.meta(id).origin,
        recordings: tree.files.filter((f) => kindOfFile(f.path) === 'recordings').length,
        bin: await this.bin.look(root, bytes),
        cost: this.flights.spent(id).cost,
        refused: this.busy(id) || (tree.links.length ? LINKED : ''),
      },
    };
  }
  async deletePlan(id: string): Promise<DeletePlan> {
    return (await this.lookAll(id)).plan;
  }
  /**
   * Deletes a flight: to the Recycle Bin, or for good when the bin can't take it and the user agreed to that.
   * `onlyCopy` says that the user knows no other copy exists.
   */
  remove(id: string, agreed: { onlyCopy: boolean; forGood: boolean }): Promise<{ kept: boolean }> {
    return this.alone(id, async (root) => {
      const { plan, bytes } = await this.lookAll(id);
      if (plan.refused) throw new Refused(409, plan.refused);
      if (plan.onlyHere.length && !agreed.onlyCopy)
        throw new Refused(
          409,
          'This flight holds the only copy of its recording. Look at it again before you delete it.',
        );
      if (plan.bin === 'ready') {
        const r = await this.bin.send(root, bytes);
        if (r === 'failed')
          throw new Refused(
            409,
            'Windows could not move this flight to the Recycle Bin. A file of it may be open in another program. Close it and try again.',
          );
        return { kept: r === 'kept' };
      }
      if (!agreed.forGood)
        throw new Refused(
          409,
          'The Recycle Bin can’t keep this flight, so it would be deleted for good. Look at it again before you delete it.',
        );
      // Renamed first: that fails, with nothing lost, while any of its files is open.
      const going = join(dirname(root), `${basename(root).slice(0, 90)}.deleting`);
      try {
        if (await lstat(going).catch(() => null)) throw new Error('taken');
        await rename(root, going);
      } catch {
        throw new Refused(
          409,
          'This flight can’t be deleted now. A file of it may be open in another program. Close it and try again.',
        );
      }
      // What makes it a flight goes last: one that could not be removed whole is still listed.
      const { files } = await readTree(going);
      await removeFiles(
        going,
        files.filter((f) => f.path !== 'studio/flight.json'),
      );
      const rest = (await readTree(going)).files;
      if (rest.some((f) => f.path !== 'studio/flight.json'))
        throw new Refused(
          409,
          'Some files of this flight could not be deleted. It is still listed: try again.',
        );
      await rm(going, { recursive: true, force: true });
      return { kept: false };
    });
  }

  /** Moves one file that the user added to the Recycle Bin. What the bin can't keep stays where it is. */
  removeOne(id: string, file: string): Promise<void> {
    return this.alone(id, async () => {
      const { size } = await stat(file);
      if ((await this.bin.send(file, size)) !== 'failed') return;
      throw new Refused(
        409,
        (await this.bin.look(file, size)) === 'ready'
          ? 'Windows could not move this file to the Recycle Bin. It may be open in another program. Close it and try again.'
          : 'The Recycle Bin can’t keep this file, so it was not removed. To delete it for good, delete it in the flight’s folder.',
      );
    });
  }

  // Opening footage ---------------------------------------------------------------------------------
  /** What opening these takes will write, with the folder's cut or without. Reads only. */
  async opening(path: string, chosen: readonly string[], withCut = false): Promise<OpeningRoom> {
    const found = this.flights.inspect(path);
    const here = await disk.device(this.config.library);
    let copy = 0;
    const takes = found.takes.filter((t) => chosen.includes(t.name));
    const footage = await Promise.all(
      takes.map(async (t, n) => {
        const session = found.kind === 'session';
        const at = (name: string) => join(dirname(t.file), name);
        const extra = session
          ? await Promise.all(['game-fixed.mkv', 'app.mkv', 'game.wav'].map((f) => sizeOf(at(f))))
          : [0, 0, 0];
        const [mended = 0, app = 0, sound = 0] = extra;
        if ((await disk.device(t.file)) !== here) copy += t.bytes + mended + app + sound;
        return {
          // Asked of the first ones only, and of none while a recording runs.
          seconds: this.recordings.on || n >= 24 ? null : await lengthOf(this.config, t.file),
          game: t.bytes,
          sound,
          app: app > 0,
          recorded: session,
          mended: mended > 0,
          copied: false,
        };
      }),
    );
    const cut = withCut ? cutOf(found.folder, found.title) : null;
    const along =
      cut && typeof cut !== 'string'
        ? await needAlong(
            this.config,
            cut,
            found.takes.map((t) => t.name),
          )
        : { copy: 0, pictures: 0, footage: [] };
    copy += along.copy;
    const { guess, known } = prepareNeed([...footage, ...along.footage]);
    const need = { sure: copy, guess: guess + along.pictures, known };
    const { free, state } = await roomFor(this.config, need);
    return {
      copy,
      editing: need.guess,
      free,
      state,
      disk: disk.name(this.config.library),
      from: disk.name(found.folder),
    };
  }
  async mayOpen(path: string, chosen: readonly string[], withCut: boolean): Promise<void> {
    const r = await this.opening(path, chosen, withCut);
    if (r.state === 'no')
      throw noRoom(
        this.config,
        'open this footage',
        { sure: r.copy, guess: r.editing, known: true },
        r.free,
      );
  }
}
