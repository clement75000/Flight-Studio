import { z } from 'zod';
import { endingSchema, SEGMENT, shotsOf } from './bookends';
import { edlSchema, withIds, type Cut } from './edl';
import { filmSeconds, type CameraChanges } from './film';

export const MAX_CUT_BYTES = 2 << 20;
const MAX_CLIPS = 1000;

const seg = z.string().regex(SEGMENT);
const text = z.string().max(500);
const seconds = z.number().min(0).max(1_000_000);
/** Folders of a flight that a picture may never land in. */
const OURS = /^(studio|segments|video|logs|edit|publish)$/i;
const picture = z
  .string()
  .max(300)
  .regex(/\.(png|jpe?g|webp|bmp)$/i)
  .refine((f) => {
    const steps = f.split(/[\\/]/);
    return (
      steps.every((p) => /^[^<>:"|?*\p{Cc}]+$/u.test(p) && !/[. ]$/.test(p)) &&
      (steps.length === 1 || !OURS.test(steps[0] ?? ''))
    );
  });
const note = z.looseObject({ at: z.number(), text, for: z.number().optional() });
const crop = z.string().regex(/^[\w.:*/+()-]{1,100}$/);
const bedName = z.string().regex(/^[A-Za-z0-9][\w-]{0,60}$/);
const bedParts = { seg: seg.optional(), in: seconds, out: seconds, gain: z.number().optional() };
const bed = z.looseObject({ name: bedName, ...bedParts });

type Known = Readonly<Record<string, readonly [z.ZodType, string]>>;
/**
 * What the edit engine reads, and what it can safely be given: several of these end up in file names and
 * in ffmpeg's filters. The words are for the list of what was left out.
 */
const CLIP: Known = {
  phase: [text, 'phase'],
  title: [text, 'title'],
  sub: [text, 'line under the title'],
  pip: [z.enum(['auto', 'on', 'off']), 'choice for the app inset'],
  pipAt: [z.enum(['br', 'bl', 'tr']), 'corner of the app inset'],
  pipSize: [z.number().int().min(100).max(1900), 'size of the app inset'],
  speed: [z.number().min(1).max(12), 'speed'],
  style: [z.enum(['lower', 'center']), 'title style'],
  taxi: [z.boolean(), 'taxi mark'],
  notes: [z.array(note).max(200), 'timed captions'],
  still: [
    z.looseObject({
      file: picture,
      crop: crop.optional(),
      from: z.number().optional(),
      to: z.number().optional(),
    }),
    'full-screen picture',
  ],
  bed: [
    z.union([bedName, z.looseObject({ name: bedName, gain: z.number().optional() })]),
    'background sound',
  ],
};
const END: Known = {
  ...CLIP,
  titleAt: [z.enum(['top', 'middle', 'bottom']), 'place of the title'],
  recap: [z.boolean(), 'list of phases'],
  drawn: [z.boolean(), 'mark that its title is in the picture'],
  screen: [endingSchema, 'shots for a screen of its own'],
};
const TOP: Known = {
  logo: [z.boolean(), 'logo'],
  progress: [z.boolean(), 'phase strip'],
  phases: [z.array(text).max(100), 'list of phases'],
  ambient: [seg, 'sound for silent takes'],
  minShot: [z.number().min(0).max(30), 'shortest shot'],
  transition: [z.number().min(0).max(10), 'length of the dissolves'],
  phaseTransition: [z.number().min(0).max(10), 'length of the dips to black'],
  dropShots: [z.array(text).max(5000), 'list of shots let go'],
  cuts: [
    z.record(
      z.string(),
      z.looseObject({
        add: z.array(z.number()).max(5000).optional(),
        skip: z.array(z.number()).max(5000).optional(),
      }),
    ),
    'corrections of the camera changes',
  ],
  beds: [z.record(bedName, z.looseObject(bedParts)), 'background sounds'],
};

/** What ends up in file names and in ffmpeg's filters. The rest is only words and choices. */
const RISKY_PART = ['bed', 'pipSize'] as const;
const RISKY_TOP = ['ambient', 'cuts', 'minShot', 'transition', 'phaseTransition'] as const;

type Loose = Record<string, unknown>;
const isObject = (x: unknown): x is Loose =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const without = (o: Loose, key: string): Loose =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
const edges = z.object({ seg, in: seconds, out: seconds });

/** A cut made outside the app, as the studio can open it. */
export interface Foreign {
  readonly cut: Cut;
  /** What had to be changed or left out, in words. */
  readonly changed: string[];
}

/** Drops the known fields whose value can't be used, and says so. */
function clean(o: Loose, known: Known, where: string, changed: string[]): Loose {
  let out = o;
  for (const [key, [schema, words]] of Object.entries(known)) {
    if (out[key] === undefined || schema.safeParse(out[key]).success) continue;
    out = without(out, key);
    changed.push(`${where}: its ${words} can’t be used, so it was left out.`);
  }
  return out;
}
/** The skill also takes a picture by its full address: inside the same folder that is a relative one. */
function near(o: Loose, folder: string): Loose {
  const still = o['still'];
  if (!folder || !isObject(still) || typeof still['file'] !== 'string') return o;
  const plain = (p: string) => p.replaceAll('\\', '/');
  const root = `${plain(folder).replace(/\/+$/, '')}/`;
  const file = plain(still['file']);
  return file.toLowerCase().startsWith(root.toLowerCase())
    ? { ...o, still: { ...still, file: file.slice(root.length) } }
    : o;
}
const bedOf = (c: Loose): unknown => (isObject(c['bed']) ? c['bed']['name'] : c['bed']);

/**
 * Reads an edit list that was not made here. It is untrusted: what the edit engine could not take safely is
 * left out and said. What nobody knows stays in the file. Only a list without any usable clip is refused,
 * with the reason.
 */
export function readForeign(raw: unknown, title: string, folder = ''): Foreign | string {
  if (!isObject(raw) || !Array.isArray(raw['clips'])) return 'It has no list of clips.';
  const listed: unknown[] = raw['clips'];
  if (listed.length > MAX_CLIPS) return `It has more than ${MAX_CLIPS} clips.`;
  const changed: string[] = [];
  const top = clean(raw, TOP, 'The cut', changed);
  const beds = isObject(top['beds']) ? top['beds'] : {};
  const part = (c: Loose, known: Known, where: string): Loose => {
    const out = clean(near(c, folder), known, where, changed);
    const bed = bedOf(out);
    if (typeof bed !== 'string' || Object.hasOwn(beds, bed)) return out;
    changed.push(`${where}: its background sound “${bed}” is not in the cut, so it was left out.`);
    return without(out, 'bed');
  };

  const clips = listed.flatMap((c, i): Loose[] => {
    const where = `Clip ${i + 1}`;
    if (!isObject(c) || !edges.safeParse(c).success) {
      changed.push(`${where} has no usable footage or times, so it was left out.`);
      return [];
    }
    const { id, why, ...rest } = part(c, CLIP, where);
    // The opening and the ending go by these names in the editor.
    const named = typeof id === 'string' && SEGMENT.test(id) && !/^(intro|outro)$/.test(id);
    return [{ ...rest, ...(named ? { id } : {}), ...(typeof why === 'string' ? { why } : {}) }];
  });
  const first = edges.safeParse(clips[0]);
  const last = edges.safeParse(clips.at(-1));
  if (!first.success || !last.success) return 'None of its clips can be used.';

  const end = (key: 'intro' | 'outro'): Loose => {
    const where = key === 'intro' ? 'The opening' : 'The ending';
    const given = raw[key];
    if (isObject(given) && edges.safeParse(given).success) {
      const e = part(given, END, where);
      if (e['title']) return e;
      changed.push(`${where} had no title, so it has the name of the flight.`);
      return { ...e, title };
    }
    const intro = key === 'intro';
    changed.push(
      `${where} was missing. Five seconds of the ${intro ? 'first' : 'last'} clip stand in for it.`,
    );
    const from = intro ? first.data : last.data;
    return intro
      ? { ...from, out: Math.min(from.out, from.in + 5), title }
      : { ...from, in: Math.max(from.in, from.out - 5), title };
  };
  const r = edlSchema.safeParse({ ...top, intro: end('intro'), clips, outro: end('outro') });
  return r.success
    ? { cut: withIds(r.data), changed }
    : `It can’t be read at ${r.error.issues[0]?.path.join('.') ?? 'its start'}.`;
}

const parts = (cut: Cut): Loose[] => [cut.intro, ...cut.clips, cut.outro];
const stillOf = (c: Loose): string | null => {
  const s = c['still'];
  return isObject(s) && typeof s['file'] === 'string' ? s['file'] : null;
};
const bedsOf = (cut: Cut): [string, Loose][] =>
  Object.entries(isObject(cut['beds']) ? cut['beds'] : {}).flatMap(([k, b]): [string, Loose][] =>
    isObject(b) ? [[k, b]] : [],
  );

/**
 * What in a cut could lead the edit engine out of the flight's folder, or put words of its own in a filter:
 * each as text, so that two cuts can be compared. `folder` is the flight's.
 */
export function unsafeIn(cut: Cut, folder: string): string[] {
  const out: string[] = [];
  const check = (name: string, schema: z.ZodType, value: unknown) => {
    if (value !== undefined && !schema.safeParse(value).success)
      out.push(`${name}: ${JSON.stringify(value)}`);
  };
  const known = (o: Loose, from: Known, keys: readonly string[]) => {
    for (const key of keys) if (from[key]) check(key, from[key][0], o[key]);
  };
  for (const given of parts(cut)) {
    const c = near(given, folder);
    check('seg', seg, c['seg']);
    known(c, CLIP, RISKY_PART);
    const { still } = c;
    if (still === undefined) continue;
    if (!isObject(still)) check('still', z.never(), still);
    else {
      // One by one: a split moves the times of a picture and leaves its file.
      check('still.file', picture, still['file'] ?? null);
      check('still.crop', crop, still['crop']);
      check('still.from', z.number(), still['from']);
      check('still.to', z.number(), still['to']);
    }
  }
  known(cut, TOP, RISKY_TOP);
  const { beds } = cut;
  if (beds !== undefined && !isObject(beds)) check('beds', z.never(), beds);
  else if (beds)
    for (const [name, b] of Object.entries(beds))
      check('beds', bed, { name, ...(isObject(b) ? b : {}) });
  return out;
}

/** The footage a cut is made of, and how many of its parts use each. */
export function segmentsOf(cut: Cut): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of [
    ...parts(cut).map((c) => c['seg']),
    ...shotsOf(cut, 'intro').map((s) => s.seg),
    ...shotsOf(cut, 'outro').map((s) => s.seg),
    ...bedsOf(cut).map(([, b]) => b['seg']),
    cut['ambient'],
  ])
    if (typeof s === 'string') out.set(s, (out.get(s) ?? 0) + 1);
  return out;
}
/** The picture files it puts over the footage. */
export const picturesOf = (cut: Cut): string[] => [
  ...new Set(parts(cut).flatMap((c) => stillOf(c) ?? [])),
];

/**
 * Takes out what would stop a render and can't be mended in the editor: pictures and sounds whose file is
 * missing. Clips stay, with their problem shown.
 */
export function withoutMissing(
  cut: Cut,
  segments: ReadonlySet<string>,
  pictures: ReadonlySet<string>,
): Foreign {
  const beds = new Set(
    bedsOf(cut)
      .filter(([, b]) => segments.has(typeof b['seg'] === 'string' ? b['seg'] : cut.intro.seg))
      .map(([k]) => k),
  );
  const mend = <T extends Loose>(c: T): T => {
    let out: Loose = c;
    if (pictures.has(stillOf(c) ?? '')) out = without(out, 'still');
    const bed = bedOf(c);
    if (typeof bed === 'string' && beds.has(bed)) out = without(out, 'bed');
    return out as T;
  };
  const changed = [
    ...[...pictures].map((p) => `The picture ${p} is missing, so it is not shown.`),
    ...[...beds].map((b) => `The background sound “${b}” was left out: its footage is missing.`),
  ];
  let next: Cut = {
    ...cut,
    intro: mend(cut.intro),
    clips: cut.clips.map(mend),
    outro: mend(cut.outro),
    ...(beds.size ? { beds: Object.fromEntries(bedsOf(cut).filter(([k]) => !beds.has(k))) } : {}),
  };
  if (typeof cut['ambient'] === 'string' && segments.has(cut['ambient'])) {
    changed.push('The sound for silent takes was left out: its footage is missing.');
    next = without(next, 'ambient') as Cut;
  }
  return { cut: next, changed };
}

/** An opening or ending that is a ready-made title sequence: its words are in the picture already. */
export const isDrawn = (c: Loose): boolean => c['drawn'] === true;

/**
 * The cut as the edit engine gets it. An engine from before `drawn` would write the title again, and keep
 * only the longest shot of a sequence that has several. So it gets a blank title, and is told that the
 * camera changes it finds there are none.
 */
export function forEngine(cut: Cut, cameraChanges: (seg: string) => readonly number[]): Cut {
  const ends = [cut.intro, cut.outro].filter(isDrawn);
  if (!ends.length) return cut;
  const blank = <T extends Loose>(c: T): T =>
    isDrawn(c) ? ({ ...without(c, 'sub'), title: ' ', recap: false } as unknown as T) : c;
  const cuts: Loose = { ...(isObject(cut['cuts']) ? cut['cuts'] : {}) };
  for (const e of ends) cuts[e.seg] = { skip: [...cameraChanges(e.seg)] };
  return { ...cut, intro: blank(cut.intro), outro: blank(cut.outro), cuts };
}
/** Gives the chapters of ready-made title sequences their names back. */
export const nameChapters = (chapters: string, cut: Cut): string =>
  chapters
    .split('\n')
    .map((l, i) => {
      const at = /^(\d+(?::\d\d)+)\s*$/.exec(l)?.[1];
      return at ? `${at} ${i === 0 ? cut.intro.title : cut.outro.title}` : l;
    })
    .join('\n');

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** What of a cut the render or the page doesn't show, in words. */
export function notShown(cut: Cut): string[] {
  const out: string[] = [];
  const unknown = new Set<string>();
  const look = (o: Loose, known: Known, own: readonly string[]) => {
    for (const k of Object.keys(o))
      if (!Object.hasOwn(known, k) && !own.includes(k)) unknown.add(k);
  };
  look(cut, TOP, ['intro', 'clips', 'outro']);
  for (const c of cut.clips) look(c, CLIP, ['id', 'why', 'seg', 'in', 'out']);
  for (const c of [cut.intro, cut.outro]) look(c, END, ['id', 'why', 'seg', 'in', 'out']);
  if (unknown.size)
    out.push(
      `The render doesn’t know these, so the film won’t show what they did: ${[...unknown].slice(0, 20).join(', ')}. They stay in the file.`,
    );
  const drawn = [cut.intro, cut.outro].filter(isDrawn).length;
  if (drawn)
    out.push(
      `${drawn === 2 ? 'The opening and the ending have their titles' : `The ${isDrawn(cut.intro) ? 'opening' : 'ending'} has its title`} in the picture already, so none is added.`,
    );
  const stills = parts(cut).filter((c) => stillOf(c) !== null).length;
  const notes = parts(cut).reduce(
    (n, c) => n + (Array.isArray(c['notes']) ? c['notes'].length : 0),
    0,
  );
  const only = [
    ...(stills ? [count(stills, 'full-screen picture', 'full-screen pictures')] : []),
    ...(notes ? [count(notes, 'timed caption', 'timed captions')] : []),
  ];
  if (only.length)
    out.push(`The preview doesn’t show ${only.join(' and ')}. The rendered film does.`);
  return out;
}

/** What a folder's cut looks like before it is brought in. */
export interface CutFound {
  readonly clips: number;
  readonly seconds: number;
}
export const cutFound = (cut: Cut, camera: CameraChanges): CutFound => ({
  clips: cut.clips.length,
  seconds: filmSeconds(cut, camera),
});

/** What is remembered of a cut that was brought in, in studio/cut-from.json. */
export const broughtSchema = z.object({
  /** The file it came from, to see whether that has changed since. */
  source: z.string(),
  /** The cut as it was brought in. */
  revision: z.string(),
  /** What was changed or left out, in words. */
  changed: z.array(z.string()),
  /** The cut this flight had before, in studio/history. */
  before: z.string().nullable(),
  /** Why the edit engine refuses it; empty when it doesn't, null when it was not asked yet. */
  engine: z.string().nullable(),
  /** The user has read this. */
  seen: z.boolean(),
});
export type Brought = z.infer<typeof broughtSchema>;
/** The cut in the folder a flight was opened from. */
export interface OriginCut {
  /** A cut that is not brought in, or was changed there since. */
  readonly offer: (CutFound & { readonly again: boolean }) | null;
  /** Why the cut in that folder can't be read. */
  readonly trouble: string;
  readonly brought: Brought | null;
}
