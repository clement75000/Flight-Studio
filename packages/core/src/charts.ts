import { z } from 'zod';
import type { BestTake, Cut } from './edl';
import { patchClip } from './edl';
import { layout, type CameraChanges } from './film';

/** The charts of a flight, from gate to gate, in the order they are used. */
export const CHART_KINDS = [
  'departure-ground',
  'departure',
  'arrival',
  'approach',
  'arrival-ground',
] as const;
export type ChartKind = (typeof CHART_KINDS)[number];
export const CHART_NAMES: Record<ChartKind, string> = {
  'departure-ground': 'Departure airport',
  departure: 'Departure route (SID)',
  arrival: 'Arrival route (STAR)',
  approach: 'Approach',
  'arrival-ground': 'Arrival airport',
};
/** The chart of an airport: no route and no runway is drawn on it, at most a ring round the stand. */
export const isGround = (kind: ChartKind): boolean => kind.endsWith('-ground');

const words = z.string().trim().max(60).default('');
const endSchema = z.object({
  /** Four letters; empty when it is not known. */
  icao: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z][A-Z0-9]{3})?$/)
    .default(''),
  runway: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^((0?[1-9]|[12]\d|3[0-6])[LCRW]?)?$/)
    .default(''),
  stand: words,
});
/** What was flown. What nobody knows stays empty: it is never guessed. */
export const flownSchema = z.object({
  from: endSchema,
  to: endSchema,
  sid: words,
  star: words,
  approach: words,
});
export type Flown = z.infer<typeof flownSchema>;
export const nothingFlown = (): Flown => flownSchema.parse({ from: {}, to: {} });
export const runwayOf = (r: string): string => (/^\d(\D|$)/.test(r) ? `0${r}` : r);

/** `W:H:X:Y` in the picture's own pixels, as the edit engine cuts it. */
export const cropSchema = z.string().regex(/^(\d{2,5}:\d{2,5}:\d{1,5}:\d{1,5})?$/);
const inAssets = z.string().regex(/^(assets\/[\w./-]+)?$/);
/** A file that the user put in the folder for charts keeps the name it came with. */
const published = z.union([inAssets, z.string().regex(/^assets\/charts\/[^\\/]+$/)]);
export const chartSchema = z.object({
  /** Also the name of its files. */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,70}$/),
  kind: z.enum(CHART_KINDS),
  title: z.string().max(200),
  /** Who publishes it, to be credited. */
  source: z.string().max(200).default(''),
  /** The page it is listed on. */
  page: z.string().max(1000).default(''),
  by: z.enum(['found', 'own']),
  /** What it was found for, so a corrected runway drops it. */
  of: z.string().max(200).default(''),
  /** As it was published, the picture made of it, and the picture with the route on it. */
  file: published,
  picture: inAssets,
  drawn: inAssets.default(''),
  /** The stand that was last looked for on the chart of an airport; it may not be printed there. */
  stand: words,
  crop: cropSchema.default(''),
});
export type Chart = z.infer<typeof chartSchema>;
export const missingSchema = z.object({ kind: z.enum(CHART_KINDS), why: z.string().max(400) });
/** A file in the folder for charts that is not looked at again: it is of no use here, or the user took it off. */
export const passedSchema = z.object({
  file: z.string(),
  /** Another file under the same name is a new one. */
  bytes: z.number(),
  /** In words, for the page; empty when the user took it off. */
  why: z.string().default(''),
});
export const chartsSchema = z.object({
  flown: flownSchema.default(nothingFlown),
  /** The user wrote it: it is never read from the footage again. */
  told: z.boolean().default(false),
  /** Where it was read, in words. */
  seen: z.string().max(1500).default(''),
  list: z.array(chartSchema).max(40).default([]),
  /** Charts that were looked for and not found. */
  missing: z.array(missingSchema).max(20).default([]),
  passed: z.array(passedSchema).default([]),
  /** Files that the app began on by itself: it does so once for each, whatever came of it. */
  begun: z.array(z.string()).default([]),
});
export type Charts = z.infer<typeof chartsSchema>;
export interface ChartsView extends Charts {
  /** Why charts can't be looked for on this PC, in words; empty when they can. */
  readonly unable: string;
  /** Names of files in the folder for charts that nobody looked at yet. */
  readonly added: readonly string[];
}
/** What the skill's `charts.mjs fetch` says about each chart, in the order it was asked. */
export const fetchedSchema = z.array(
  z.discriminatedUnion('ok', [
    z.object({
      ok: z.literal(true),
      name: z.string(),
      file: z.string(),
      picture: z.string(),
      pages: z.number(),
    }),
    z.object({ ok: z.literal(false), name: z.string(), error: z.string() }),
  ]),
);
export type Fetched = z.infer<typeof fetchedSchema>[number];
export const MAX_CHART_BYTES = 40 << 20;
export const CHART_FILE = /\.(pdf|png|jpe?g)$/i;

/** What a kind of chart is looked for with; empty when the flight had none, or nobody knows it. */
export function askedFor(f: Flown, kind: ChartKind): string {
  const [from, to] = [f.from.icao, f.to.icao];
  const rw = (r: string) => (r ? `runway ${runwayOf(r)}` : '');
  const all = (icao: string, ...rest: string[]) =>
    icao ? [icao, ...rest].filter(Boolean).join(', ') : '';
  switch (kind) {
    case 'departure-ground':
      return from;
    case 'departure':
      return f.sid && all(from, rw(f.from.runway), f.sid);
    case 'arrival':
      return f.star && all(to, rw(f.to.runway), f.star);
    case 'approach':
      return f.approach && all(to, rw(f.to.runway), f.approach);
    case 'arrival-ground':
      return to;
  }
}
/** Charts the flight used that are not there yet. */
export const lacking = (c: Pick<Charts, 'flown' | 'list'>): ChartKind[] =>
  CHART_KINDS.filter((k) => askedFor(c.flown, k) && !c.list.some((x) => x.kind === k));
/** Kinds without a chart: what a file in the folder for charts may be, also when nobody knows that it was flown. */
export const openKinds = (c: Pick<Charts, 'list'>): ChartKind[] =>
  CHART_KINDS.filter((k) => !c.list.some((x) => x.kind === k));
/** Where the aircraft stood at the airport of this chart; empty when nobody knows, or on a chart of a route. */
export const standOn = (f: Flown, kind: ChartKind): string =>
  isGround(kind) ? (kind === 'departure-ground' ? f.from : f.to).stand : '';
/** Charts for Claude to look at: the route or the stand is not looked for yet, or it may be the wrong sheet. */
export const undrawn = (c: Pick<Charts, 'flown' | 'list'>): Chart[] =>
  c.list.filter((x) => {
    const stand = standOn(c.flown, x.kind);
    return shownFile(x) === null || (stand !== '' && x.stand !== stand);
  });
/** What the user corrected. Charts found for something else go; the user's own stay. */
export function correct(c: Charts, flown: Flown): Charts {
  const same = (k: ChartKind) => askedFor(flown, k) === askedFor(c.flown, k);
  return {
    ...c,
    flown,
    told: true,
    list: c.list
      .filter((x) => x.by === 'own' || x.of === askedFor(flown, x.kind))
      // A ring round the stand that was wrong goes with it.
      .map((x) =>
        standOn(flown, x.kind) === standOn(c.flown, x.kind) ? x : { ...x, drawn: '', stand: '' },
      ),
    missing: c.missing.filter((m) => same(m.kind)),
    // A file that was of no use for the old route may be the one for the new.
    ...(CHART_KINDS.every(same) ? {} : { passed: c.passed.filter((p) => !p.why), begun: [] }),
  };
}
export const inOrder = (list: readonly Chart[]): Chart[] =>
  [...list].sort((a, b) => CHART_KINDS.indexOf(a.kind) - CHART_KINDS.indexOf(b.kind));

// In the film ------------------------------------------------------------------------------------
/** A picture shown over a clip, as the edit engine reads it. Times are seconds of the clip on the screen. */
const stillSchema = z.looseObject({
  file: z.string(),
  crop: z.string().optional(),
  from: z.number().optional(),
  to: z.number().optional(),
  chart: z.boolean().optional(),
});
export const stillOf = (clip: Record<string, unknown>) => {
  const r = stillSchema.safeParse(clip['still']);
  return r.success ? r.data : null;
};
/**
 * The picture of a chart that the film shows; null while it is not ready for it. An airport chart is ready without
 * a drawing. One that was drawn on without a stand has a ring round the runway, as they once had: it is not shown.
 */
export function shownFile(c: Chart): string | null {
  if (!isGround(c.kind)) return c.drawn || null;
  if (c.by === 'found' && !c.crop) return null;
  return (c.stand && c.drawn) || c.picture;
}
/** The name of the drawing. Another stand gets another file: a cut may still show the one before. */
export const drawingOf = (c: Pick<Chart, 'id' | 'kind'>, stand: string): string =>
  isGround(c.kind) ? `${c.id}-stand-${stand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : c.id;
/** The chart that a picture is of, also when it was drawn on again since. */
export const chartIn = (list: readonly Chart[], file: string): Chart | undefined => {
  const f = file.replaceAll('\\', '/');
  return list.find(
    (c) =>
      [c.drawn, c.picture, `assets/${c.id}.png`].includes(f) ||
      (isGround(c.kind) && f.startsWith(`assets/${c.id}-stand-`)),
  );
};
export const clipWith = (cut: Cut, c: Chart): string | null =>
  cut.clips.find((x) => {
    const s = stillOf(x);
    return s !== null && chartIn([c], s.file) !== undefined;
  })?.id ?? null;
/** Whether the film has this chart as it is now, not as it was drawn before. */
export const isShown = (cut: Cut, c: Chart): boolean => {
  const clip = cut.clips.find((x) => x.id === clipWith(cut, c));
  return clip !== undefined && stillOf(clip)?.file.replaceAll('\\', '/') === shownFile(c);
};
export const takeOff = (cut: Cut, clip: string): Cut => patchClip(cut, clip, { still: undefined });

type Stage = 'out' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'approach' | 'landing' | 'in';
/** Where a clip is in the flight. Phases are free words, and "Taxi" after a landing is the taxi in. */
function stagesOf(cut: Cut): (Stage | null)[] {
  let now: Stage | null = null;
  let landed = false;
  return cut.clips.map((c) => {
    const p = c.phase?.toLowerCase() ?? '';
    const next: Stage | null = /taxi.?in|park|arrival gate|shut.?down/.test(p)
      ? 'in'
      : /land|touch/.test(p)
        ? 'landing'
        : /approach|final/.test(p)
          ? 'approach'
          : /descen/.test(p)
            ? 'descent'
            : /cruise/.test(p)
              ? 'cruise'
              : /climb/.test(p)
                ? 'climb'
                : /take.?off|line.?up/.test(p)
                  ? 'takeoff'
                  : /taxi|push|gate|stand|start|plan|board/.test(p)
                    ? landed
                      ? 'in'
                      : 'out'
                    : null;
    if (next) now = next;
    if (now === 'landing' || now === 'in') landed = true;
    return now;
  });
}
/** Where a chart belongs, the best part first. */
const PLACE: Record<ChartKind, readonly Stage[]> = {
  'departure-ground': ['out'],
  departure: ['out', 'climb'],
  arrival: ['descent', 'cruise'],
  approach: ['approach', 'descent'],
  'arrival-ground': ['in'],
};
/** Seconds: a moment of the picture first, then long enough to read a chart. */
const LEAD = 0.6;
const READ = 7.8;
export const CHART_ROOM = 6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Lays the charts over the cut: each on the longest free clip of its part of the flight, in the order they were
 * used. A clip that has a picture already is left alone, and so is every shot the pilot set up for the film. A chart
 * that was drawn on again takes the place of its older picture.
 */
export function placeCharts(
  cut: Cut,
  charts: readonly Chart[],
  o: { readonly camera?: CameraChanges; readonly best?: readonly BestTake[] } = {},
): { cut: Cut; placed: string[]; left: string[] } {
  const stages = stagesOf(cut);
  const film = new Map(layout(cut, o.camera).map((p) => [p.id, p]));
  const placed: string[] = [];
  const left: string[] = [];
  const there = (c: Chart) => cut.clips.findIndex((x) => x.id === clipWith(cut, c));
  let after = -1;
  for (const c of inOrder(charts)) {
    const file = shownFile(c);
    const already = there(c);
    if (already >= 0) after = Math.max(after, already);
    if (!file) continue;
    // What edit.mjs must know: nothing is drawn on this one, and that is right.
    const picture = {
      file,
      ...(c.crop ? { crop: c.crop } : {}),
      ...(file === c.picture ? { chart: false } : {}),
    };
    const on = cut.clips[already];
    if (on) {
      if (isShown(cut, c)) continue;
      const { from, to } = stillOf(on) ?? {};
      cut = patchClip(cut, on.id, {
        still: {
          ...picture,
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
        },
      });
      placed.push(c.id);
      continue;
    }
    const rooms = cut.clips.flatMap((clip, i) => {
      if (i <= after || clip['still'] !== undefined) return [];
      if (o.best?.some((b) => b.seg === clip.seg && b.t0 < clip.out && b.t1 > clip.in)) return [];
      // Within one camera: a chart must not lie over a dissolve.
      const [part] = [...(film.get(clip.id)?.parts ?? [])].sort(
        (a, b) => b.to - b.from - (a.to - a.from),
      );
      if (!part || part.to - part.from < CHART_ROOM) return [];
      const start = Math.max(0, part.in - clip.in) / (clip.speed ?? 1);
      // Beyond the time to read it, a clip without words on it is worth more than a longer one.
      const worth = Math.min(part.to - part.from, 12) - (clip.title || clip.sub ? 3 : 0);
      return [{ i, clip, start, seconds: part.to - part.from, worth }];
    });
    const room = PLACE[c.kind]
      .map((s) => rooms.filter((r) => stages[r.i] === s).sort((a, b) => b.worth - a.worth)[0])
      .find((r) => r !== undefined);
    if (!room) {
      left.push(c.id);
      continue;
    }
    const from = room.start + LEAD;
    cut = patchClip(cut, room.clip.id, {
      still: {
        ...picture,
        from: r1(from),
        to: r1(Math.min(from + READ, room.start + room.seconds - LEAD)),
      },
    });
    after = room.i;
    placed.push(c.id);
  }
  return { cut, placed, left };
}

// ChartFox ---------------------------------------------------------------------------------------
export interface ListedChart {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  /** ChartFox's number for its kind. */
  readonly type: number;
}
const TYPES: Record<ChartKind, readonly number[]> = {
  'departure-ground': [3],
  departure: [4],
  arrival: [5],
  approach: [6, 7],
  'arrival-ground': [3],
};
const APPROACHES = ['ILS', 'LOC', 'RNP', 'RNAV', 'GLS', 'VOR', 'NDB', 'VISUAL', 'LDA'];
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ');

/** The charts of an airport's list that a flight used, by their names. Empty when none says so. */
export function matchCharts(
  kind: ChartKind,
  f: Flown,
  list: readonly ListedChart[],
): ListedChart[] {
  const runway = runwayOf(kind === 'departure' ? f.from.runway : f.to.runway);
  const score = (c: ListedChart): number => {
    const name = ` ${plain(`${c.name} ${c.code}`)} `;
    const has = (w: string) => w !== '' && name.includes(` ${w} `);
    // "RWY 07" also names 07L; "RWY 05/23" and "RWY 07L 07R" name two.
    const side = /^(\d\d)([LCRW]?)$/.exec(runway);
    const other = /\b(RWY|RUNWAY)S?\b/.test(name);
    const onRunway =
      side !== null &&
      (has(runway) || (side[2] !== '' && has(side[1] ?? '')) || has(`RWY${runway}`));
    if (kind === 'departure' || kind === 'arrival') {
      const route = plain(kind === 'departure' ? f.sid : f.star).replace(/ /g, '');
      const [, fix = '', version = ''] = /^([A-Z]+)(\d[A-Z]?)$/.exec(route) ?? ['', route, ''];
      if (!fix) return 0;
      const tight = name.replace(/ /g, '');
      if (tight.includes(fix + version)) return 3;
      // A chart may write NIDUL 1W for the NIDU1W of the flight computer.
      const word = name.split(' ').some((w) => fix.length > 3 && w.startsWith(fix.slice(0, 4)));
      if (word) return 2;
      return onRunway ? 1 : 0;
    }
    if (kind === 'approach') {
      if (other && !onRunway) return 0;
      if (!onRunway) return 0;
      const flown = plain(f.approach).split(' ');
      const type = APPROACHES.find((t) => flown.some((w) => w.startsWith(t)));
      if (!type) return 0;
      const same = (t: string) => name.includes(` ${t}`);
      const known =
        same(type) || (type === 'RNP' && same('RNAV')) || (type === 'RNAV' && same('RNP'));
      if (!known) return 0;
      const letter =
        flown.find((w) => /^[U-Z]$/.test(w)) ?? /[A-Z]([U-Z])$/.exec(flown[0] ?? '')?.[1];
      return letter && has(letter) ? 3 : letter && /\s[U-Z]\s/.test(name) ? 1 : 2;
    }
    return /\b(AERODROME|AIRPORT|AIRFIELD|ADC)\b/.test(name)
      ? 3
      : /\b(GROUND|GMC|TAXI|MOVEMENT)\b/.test(name)
        ? 2
        : 1;
  };
  const rated = list
    .filter((c) => TYPES[kind].includes(c.type))
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0);
  const top = Math.max(0, ...rated.map((x) => x.s));
  return rated
    .filter((x) => x.s === top)
    .slice(0, 3)
    .map((x) => x.c);
}
/** The user's ChartFox account, as the page shows it. */
export interface ChartFoxView {
  /** `no-client`: a client ID has to be entered first. */
  readonly state: 'no-client' | 'off' | 'waiting' | 'on';
  readonly name: string;
  /** The user entered a client ID. It is stored, and never shown again. */
  readonly ownClient: boolean;
  /** And a client secret with it. */
  readonly ownSecret: boolean;
  /** The address the user's application at ChartFox must send them back to. */
  readonly returnsTo: string;
  /** Where to sign in, while it waits for that. */
  readonly address: string;
  readonly problem: string;
}
/** Charts of the flight on ChartFox. They are for looking at only: they never go into a film (ADR 0018). */
export interface Viewing {
  readonly connected: boolean;
  readonly charts: readonly {
    readonly id: string;
    readonly kind: ChartKind;
    readonly name: string;
    readonly icao: string;
  }[];
}
