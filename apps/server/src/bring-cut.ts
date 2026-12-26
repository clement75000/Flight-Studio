import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { access } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import {
  broughtSchema,
  cutFound,
  edlSchema,
  MAX_CUT_BYTES,
  picturesOf,
  readForeign,
  segmentsOf,
  withIds,
  withoutMissing,
  type Brought,
  type CameraChanges,
  type Cut,
  type OriginCut,
} from '@flight-studio/core';
import { cameraChanges } from './camera';
import { readJson, writeWhole } from './config';
import type { Flights } from './flights';
import { Refused, said } from './refused';

const PICTURE_BYTES = 40 << 20;
const PICTURES = 200;

/** A cut found in a folder outside the library, read and made safe. Nothing in that folder is run or changed. */
export interface FolderCut {
  readonly folder: string;
  readonly cut: Cut;
  readonly changed: readonly string[];
  /** Tells whether the file has changed since. */
  readonly source: string;
}

/** A plain file inside a folder, or null. A link that leads out of the folder is not followed. */
function inside(folder: string, path: string): string | null {
  try {
    const root = realpathSync(folder);
    const full = realpathSync(resolve(root, path));
    return full.startsWith(root.endsWith(sep) ? root : root + sep) && statSync(full).isFile()
      ? full
      : null;
  } catch {
    return null;
  }
}
const list = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** The cut a folder holds; words when it can't be read, null when there is none. */
export function cutOf(folder: string, title: string): FolderCut | string | null {
  if (!existsSync(join(folder, 'edl.json'))) return null;
  const no = (why: string) => `There is a cut (edl.json), but it can’t be opened. ${why}`;
  const file = inside(folder, 'edl.json');
  if (!file) return no('It is not a file of that folder.');
  if (statSync(file).size > MAX_CUT_BYTES) return no('It is too large to be one.');
  try {
    const bytes = readFileSync(file);
    const r = readForeign(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')), title, folder);
    if (typeof r === 'string') return no(r);
    return { ...r, folder, source: createHash('sha256').update(bytes).digest('hex').slice(0, 16) };
  } catch {
    return no('It is damaged, or was being written.');
  }
}
/** The camera changes that folder already knows of. */
export const cameraIn = (c: FolderCut): CameraChanges =>
  Object.fromEntries(
    [...segmentsOf(c.cut).keys()].map((seg) => [seg, cameraChanges(c.folder, seg)]),
  );
/** The files a segment of that folder has, and where they go in a flight. Null when it is not there. */
function segmentFiles(folder: string, seg: string): [from: string, to: string][] | null {
  const at = (kind: string) => inside(folder, join('segments', `${seg}${kind}.mp4`));
  const game = at('.game') ?? at('');
  if (!game) return null;
  const pip = at('.pip');
  return [
    [game, `segments/${seg}.game.mp4`],
    [at('') ?? game, `segments/${seg}.mp4`],
    ...(pip ? [[pip, `segments/${seg}.pip.mp4`] as [string, string]] : []),
  ];
}
/** What would come along with a cut, besides the takes named here. Reads only. */
export function comesAlong(
  { folder, cut }: FolderCut,
  takes: readonly string[],
): { segments: string[][]; pictures: string[] } {
  const others = [...segmentsOf(cut).keys()].filter((s) => !takes.includes(s));
  return {
    segments: others.flatMap((s) => {
      const files = segmentFiles(folder, s);
      return files ? [files.map(([from]) => from)] : [];
    }),
    pictures: picturesOf(cut)
      .slice(0, PICTURES)
      .flatMap((name) => inside(folder, name) ?? [])
      .filter((f) => statSync(f).size <= PICTURE_BYTES),
  };
}
/** The films somebody already rendered there. Only mentioned. */
export const filmsOf = (folder: string): string[] =>
  list(folder)
    .filter((n) => /^final[\w .-]*\.mp4$/i.test(n))
    .slice(0, 20);

/**
 * Footage and pictures that came with a cut: `studio/brought-in.json`. The app did not make these files and
 * can't make them again, so nothing may take them for its own work and delete them.
 */
const comeAlongSchema = z.object({ segments: z.array(z.string()), files: z.array(z.string()) });
export function cameAlong(dir: string): z.infer<typeof comeAlongSchema> {
  const r = comeAlongSchema.safeParse(readJson(join(dir, 'studio', 'brought-in.json')));
  return r.success ? r.data : { segments: [], files: [] };
}

const noteFile = (dir: string) => join(dir, 'studio', 'cut-from.json');
export function brought(dir: string): Brought | null {
  const r = broughtSchema.safeParse(readJson(noteFile(dir)));
  return r.success ? r.data : null;
}
export function setBrought(dir: string, change: Partial<Brought>): void {
  const b = brought(dir);
  if (b) writeWhole(noteFile(dir), JSON.stringify({ ...b, ...change }, null, 2));
}

const changedSince = (from: string, to: string): boolean => {
  const a = statSync(from);
  const b = statSync(to);
  return a.size !== b.size || a.mtimeMs > b.mtimeMs;
};

/**
 * Puts a folder's cut in a flight, with the segments and pictures it needs. `takes` is the footage that folder
 * holds: a take the user left out stays out. Prepare the flight after it.
 */
export function bringCut(
  flights: Flights,
  id: string,
  from: FolderCut,
  takes: readonly string[],
  revision: string | null,
): void {
  const dir = flights.folder(id);
  const had = cameAlong(dir);
  const marks = flights.marks(id);
  const own = new Set(marks.map((m) => m.step).filter((s) => !had.segments.includes(s)));
  const changed = [...from.changed];
  if (revision !== null && revision !== flights.revision(id))
    throw new Refused(409, 'The cut was changed somewhere else since you opened it.');

  const missing = new Set<string>();
  const segments: string[] = [];
  const files: string[] = [];
  for (const [seg, uses] of segmentsOf(from.cut)) {
    if (own.has(seg)) continue;
    const wanted = segmentFiles(from.folder, seg);
    if (takes.includes(seg) || !wanted) {
      missing.add(seg);
      changed.push(
        `The footage “${seg}” ${takes.includes(seg) ? 'was not brought in' : 'is missing from that folder'}. The cut uses it ${uses === 1 ? 'once' : `${uses} times`}.`,
      );
      continue;
    }
    if (
      had.segments.includes(seg) &&
      wanted.some(([f, to]) => existsSync(join(dir, to)) && changedSince(f, join(dir, to)))
    ) {
      // Made again since: the old links go, never the files they lead to.
      for (const kind of ['.mp4', '.game.mp4', '.pip.mp4', '.game.mp4.cuts.json'])
        rmSync(join(dir, 'segments', seg + kind), { force: true });
      rmSync(join(dir, 'studio', 'takes', `${seg}.json`), { force: true });
    }
    for (const [f, to] of wanted) if (!existsSync(join(dir, to))) flights.bring(id, seg, f, to);
    segments.push(seg);
    files.push(...wanted.map(([, to]) => to));
  }

  const gone = new Set<string>();
  for (const [n, name] of picturesOf(from.cut).entries()) {
    const file = n < PICTURES ? inside(from.folder, name) : null;
    if (!file || statSync(file).size > PICTURE_BYTES) {
      gone.add(name);
      continue;
    }
    const to = join(dir, name);
    if (existsSync(to) && changedSince(file, to)) {
      mkdirSync(join(dir, 'studio', 'history'), { recursive: true });
      renameSync(to, join(dir, 'studio', 'history', `${Date.now()}-${n}${extname(name)}`));
    }
    if (!existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(file, to);
    }
    files.push(name.replaceAll('\\', '/'));
  }

  writeWhole(
    join(dir, 'studio', 'brought-in.json'),
    JSON.stringify(
      {
        segments: [...new Set([...had.segments, ...segments])],
        files: [...new Set([...had.files, ...files])],
      },
      null,
      2,
    ),
  );
  // Listed as takes after the filmed ones, so the page can play and use them like any footage.
  const start = Math.max(0, ...marks.map((m) => m.startMs));
  flights.addMarks(
    id,
    segments
      .filter((s) => !marks.some((m) => m.step === s))
      .map((step, i) => ({ step, startMs: start + i + 1, gameStartMs: start + i + 1 })),
  );

  const { cut, changed: more } = withoutMissing(from.cut, missing, gone);
  changed.push(...more);
  const scripts = list(from.folder).filter((n) => /^edit[\w-]*\.(mjs|js|py)$/i.test(n));
  if (scripts.length)
    changed.push(
      `That folder has an edit script of its own (${scripts.slice(0, 3).join(', ')}). What it does beyond the cut is not carried over.`,
    );
  const replaces = flights.revision(id) !== '';
  const saved = flights.saveCut(id, cut, null);
  // These speak about the clips of the cut before it.
  for (const f of ['proposal.json', 'rejected.json', 'critique.json'])
    rmSync(join(dir, 'studio', f), { force: true });
  const kept: Brought = {
    source: from.source,
    revision: saved,
    changed:
      changed.length > 60
        ? [...changed.slice(0, 60), `And ${changed.length - 60} more like these.`]
        : changed,
    // saveCut has just put it there.
    before: replaces
      ? (list(join(dir, 'studio', 'history'))
          .filter((n) => /^edl-\d+\.json$/.test(n))
          .sort()
          .at(-1) ?? null)
      : null,
    engine: null,
    seen: false,
  };
  writeWhole(noteFile(dir), JSON.stringify(kept, null, 2));
}

/** Footage that came along but can't be used: it leaves the flight, and the page says so. */
export function giveUp(flights: Flights, id: string, seg: string, why: unknown): void {
  const dir = flights.folder(id);
  const b = brought(dir);
  flights.dropMark(id, seg);
  if (b)
    setBrought(dir, {
      changed: [...b.changed, `The footage “${seg}” can’t be used: ${said(why).slice(0, 300)}`],
      seen: false,
    });
}

/** Puts back the cut this flight had before. The one that was brought in goes to studio/history. */
export function putBack(flights: Flights, id: string, revision: string): string {
  const dir = flights.folder(id);
  const name = brought(dir)?.before;
  const old = name
    ? edlSchema.safeParse(readJson(join(dir, 'studio', 'history', basename(name))))
    : null;
  if (!old?.success) throw new Refused(404, 'The cut from before is no longer there.');
  const saved = flights.saveCut(id, withIds(old.data), revision);
  for (const f of ['proposal.json', 'rejected.json', 'critique.json', 'cut-from.json'])
    rmSync(join(dir, 'studio', f), { force: true });
  return saved;
}

/** Whether a folder answers soon. A network disk that is away would hold everything up. */
const answers = (folder: string): Promise<boolean> =>
  Promise.race([
    access(folder).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((r) => {
      setTimeout(r, 2000, false).unref();
    }),
  ]);

/** The cut in the folder a flight was opened from, if it still has one. */
export async function originCut(flights: Flights, id: string): Promise<FolderCut | string | null> {
  const { origin, title } = flights.meta(id);
  return origin && (await answers(origin)) && statSync(origin).isDirectory()
    ? cutOf(origin, title)
    : null;
}
export async function originView(flights: Flights, id: string): Promise<OriginCut> {
  const b = brought(flights.folder(id));
  const c = await originCut(flights, id);
  const cut = typeof c === 'string' ? null : c;
  return {
    offer:
      cut && cut.source !== b?.source
        ? { ...cutFound(cut.cut, cameraIn(cut)), again: b !== null }
        : null,
    trouble: typeof c === 'string' ? c : '',
    brought: b,
  };
}
