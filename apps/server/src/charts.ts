import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import {
  askedFor,
  CHART_KINDS,
  CHART_NAMES,
  chartIn,
  drawingOf,
  isGround,
  standOn,
  CHART_SHEET,
  chartsSchema,
  correct,
  cropSchema,
  flownSchema,
  inOrder,
  lacking,
  MAX_CHART_BYTES,
  missingSchema,
  openKinds,
  shiftOf,
  undrawn,
  type Chart,
  type ChartKind,
  type Charts as Kept,
  type ChartsView,
  type FlightView,
  type Flown,
} from '@flight-studio/core';
import {
  chartGrid,
  chartPicture,
  drawChart,
  fetchCharts,
  hasChartSkill,
  pictureSize,
  takeFrame,
  toJpeg,
  type Step,
} from '@flight-studio/media';
import { addedTo, stampOf, typeOf, type Added } from './chart-folder';
import {
  drawAgainPrompt,
  drawPrompt,
  moreFramesPrompt,
  readPrompt,
  searchAgainPrompt,
  searchPrompt,
  sortPrompt,
  trackFacts,
  type Sheet,
  type Shown,
} from './chart-prompts';
import { ask, type Session, type Talk } from './claude';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused, said } from './refused';

const READS = 5;
const SEARCHES = 2;
const DRAWS = 9;
const SORTS = 2;
/** Files that Claude tells apart in one request. */
const AT_ONCE = 12;
/** Files are often put in a folder one after the other. */
const SETTLED_MS = 4000;
const EACH = 3;
const SHORT: Record<ChartKind, string> = {
  'departure-ground': 'ground',
  departure: 'sid',
  arrival: 'star',
  approach: 'approach',
  'arrival-ground': 'ground',
};
const UNABLE =
  'Your media skills are too old to find charts. In Claude Code: /plugin update media@claude-skills';
const NO_WEB = 'Claude may not use the web. Turn it on under Settings, or add this chart yourself.';

const readSchema = z.object({
  say: z.string(),
  want: z
    .array(z.object({ seg: z.string(), at: z.number().min(0), from: z.enum(['game', 'app']) }))
    .max(12),
  flown: flownSchema,
  seen: z.string(),
});
const linksSchema = z.object({
  say: z.string(),
  charts: z
    .array(
      z.object({
        kind: z.enum(CHART_KINDS),
        title: z.string(),
        source: z.string(),
        page: z.string(),
        url: z.string(),
      }),
    )
    .max(20),
  missing: z.array(missingSchema).max(10),
});
const sortSchema = z.object({
  say: z.string(),
  files: z
    .array(
      z.object({
        id: z.string(),
        purpose: z.enum(CHART_KINDS).nullable(),
        title: z.string(),
        publisher: z.string(),
        why: z.string(),
      }),
    )
    .max(40),
});
const point = z.object({ x: z.number(), y: z.number() });
const drawSchema = z.object({
  say: z.string(),
  look: z
    .array(z.object({ id: z.string(), area: cropSchema, page: z.number().int().min(1).nullable() }))
    .max(10),
  charts: z
    .array(
      z.object({
        id: z.string(),
        use: z.boolean(),
        why: z.string(),
        crop: cropSchema,
        route: z.array(point.extend({ name: z.string().max(40) })).max(60),
        runway: z.array(point).max(2),
        stand: point.nullable(),
      }),
    )
    .max(40),
  done: z.boolean(),
});
type Verdict = z.infer<typeof drawSchema>['charts'][number];
const problemsOf = (e: z.ZodError) =>
  `Your answer can’t be used: ${e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}. Answer again.`;

/** A link that may be shown on the page: only ever to the web, and without a sign-in in it. */
const webPage = (s: string): string => {
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href.slice(0, 1000) : '';
  } catch {
    return '';
  }
};

/** The publisher's own link to a chart, from the user's account elsewhere. It is used once and kept nowhere. */
export interface OfficialLink {
  readonly kind: ChartKind;
  readonly title: string;
  readonly url: string;
}
export type OfficialLinks = (
  flown: Flown,
  kinds: readonly ChartKind[],
  signal: AbortSignal,
) => Promise<OfficialLink[]>;

/** What a turn with Claude is about. */
interface Turn {
  readonly id: string;
  readonly v: FlightView;
  readonly step: Step;
  readonly talk: Talk;
}

/**
 * The charts a flight used, from gate to gate (ADR 0018). Three requests to Claude, each with the least it needs:
 * what was flown (this flight's pictures, no web), where its charts are published (the web, no files), and where
 * the route lies on them (their pictures only). The skill's scripts download and draw; Claude runs nothing.
 */
export class Charts {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly official: OfficialLinks = () => Promise.resolve([]),
  ) {}
  private path(id: string): string {
    return join(this.flights.folder(id), 'studio', 'charts.json');
  }
  kept(id: string): Kept {
    const r = chartsSchema.safeParse(readJson(this.path(id)) ?? {});
    return r.success ? r.data : chartsSchema.parse({});
  }
  private keep(id: string, change: Partial<Kept>): Kept {
    const next = { ...this.kept(id), ...change };
    writeWhole(this.path(id), JSON.stringify({ ...next, list: inOrder(next.list) }, null, 2));
    return next;
  }
  unable(): string {
    return hasChartSkill(this.config.tools.skills) ? '' : UNABLE;
  }
  view(id: string): ChartsView {
    const c = this.kept(id);
    const there = (f: string) => existsSync(join(this.flights.folder(id), f));
    return {
      ...c,
      list: inOrder(c.list).filter((x) => there(x.picture)),
      passed: c.passed.filter((p) => p.why && there(p.file)),
      unable: this.unable(),
      added: this.added(id, c).map((a) => basename(a.file)),
    };
  }
  /** Files in the folder for charts that wait to be looked at. None when every kind of chart is there. */
  private added(id: string, c: Kept): Added[] {
    const nowhere = c.told && !c.flown.from.icao && !c.flown.to.icao;
    return nowhere || !openKinds(c).length ? [] : addedTo(this.flights.folder(id), c);
  }
  /** Whether files were put there that the app should begin on by itself. It answers yes once for each. */
  begin(id: string): boolean {
    if (this.unable()) return false;
    const c = this.kept(id);
    const files = this.added(id, c);
    if (files.every((a) => c.begun.includes(stampOf(a)))) return false;
    if (files.some((a) => Date.now() - a.at < SETTLED_MS)) return false;
    this.keep(id, { begun: [...new Set([...c.begun, ...files.map(stampOf)])] });
    return true;
  }
  /** Files that are not to be looked at again. */
  private passed(id: string, now: Kept, files: readonly { file: string; why: string }[]) {
    const dir = this.flights.folder(id);
    return [
      ...now.passed.filter((p) => !files.some((f) => f.file === p.file)),
      ...files.flatMap((f) => {
        const bytes = f.file && statSync(join(dir, f.file), { throwIfNoEntry: false })?.size;
        return typeof bytes === 'number' ? [{ file: f.file, why: f.why.slice(0, 400), bytes }] : [];
      }),
    ];
  }
  /** Who published the charts in this flight's cut. */
  sources(id: string, files: readonly string[]): string[] {
    const used = this.kept(id).list.filter((c) => files.some((f) => chartIn([c], f)));
    return [...new Set(used.map((c) => c.source).filter(Boolean))];
  }

  correct(id: string, flown: Flown): void {
    this.keep(id, correct(this.kept(id), flown));
  }
  /** Takes a chart off the list. Its files stay in the flight's folder: a cut, or a step back, may use them. */
  remove(id: string, chart: string): void {
    const now = this.kept(id);
    const gone = now.list.find((c) => c.id === chart);
    if (!gone) throw new Refused(404, 'That chart is not there any more.');
    this.keep(id, {
      list: now.list.filter((c) => c !== gone),
      passed: this.passed(id, now, [{ file: gone.file, why: '' }]),
    });
  }
  /** Takes in a chart of the user's, whole or not at all, and never over another file. */
  async add(
    id: string,
    o: { name: string; kind: ChartKind; instead: string },
    from: Readable,
    signal: AbortSignal,
  ): Promise<void> {
    if (this.unable()) throw new Refused(503, UNABLE);
    const dir = this.flights.folder(id);
    const part = join(dir, 'studio', `chart-${randomUUID()}.part`);
    let bytes = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        done(
          bytes > MAX_CHART_BYTES
            ? new Refused(413, 'That file is larger than 40 MB. Save only the page with the chart.')
            : null,
          chunk,
        );
      },
    });
    const made: string[] = [];
    try {
      await pipeline(from, count, createWriteStream(part));
      const type = typeOf(part);
      if (!type) throw new Refused(422, 'That is not a chart. Use a PDF, PNG or JPEG file.');
      const { flown } = this.kept(id);
      const icao = (o.kind.startsWith('departure') ? flown.from : flown.to).icao;
      const name = this.free(dir, `${icao.toLowerCase() || 'own'}-${SHORT[o.kind]}`);
      const [file, picture] = [`assets/charts/${name}.${type}`, `assets/plain/${name}.png`];
      mkdirSync(join(dir, 'assets', 'charts'), { recursive: true });
      // A folder that is a link may lead anywhere.
      this.flights.file(id, 'assets/charts');
      renameSync(part, join(dir, file));
      made.push(file, picture);
      const step: Step = { signal, say: () => {} };
      await chartPicture(this.config.tools, dir, file, join(dir, picture), 1, step).catch(
        (e: unknown) => {
          throw new Refused(422, `No picture could be made of that file: ${said(e)}`);
        },
      );
      const title = o.name
        .replace(/^.*[\\/]/, '')
        .replace(/\.\w+$/, '')
        .replace(/[\p{Cc}\s]+/gu, ' ')
        .trim()
        .slice(0, 120);
      const chart: Chart = {
        ...{ id: name, kind: o.kind, title: title || CHART_NAMES[o.kind], source: '', page: '' },
        ...{ by: 'own', of: '', file, picture, drawn: '', stand: '', crop: '' },
      };
      const now = this.kept(id);
      this.keep(id, {
        list: [...now.list.filter((c) => c.id !== o.instead), chart],
        passed: this.passed(
          id,
          now,
          now.list.filter((c) => c.id === o.instead).map((c) => ({ file: c.file, why: '' })),
        ),
        missing: now.missing.filter((m) => m.kind !== o.kind),
      });
      made.length = 0;
    } finally {
      rmSync(part, { force: true });
      for (const m of made) rmSync(join(dir, m), { force: true });
    }
  }
  /** A name no file has yet. The skill's script looks for the same ones. */
  private free(dir: string, base: string): string {
    const taken = (n: string) =>
      [`charts/${n}.pdf`, `charts/${n}.png`, `charts/${n}.jpg`, `plain/${n}.png`, `${n}.png`].some(
        (f) => existsSync(join(dir, 'assets', f)),
      );
    let name = base;
    for (let n = 2; taken(name); n++) name = `${base}-${n}`;
    return name;
  }

  /**
   * Does what is left to do: reads what was flown, takes in the files the user put in the folder, finds the charts that
   * are still missing, and draws on those that are not. `search` is false when nobody asked for the web to be searched.
   */
  async find(
    t: Turn,
    facts: string,
    sheets: () => Promise<string[]>,
    search: boolean,
  ): Promise<void> {
    if (this.unable()) throw new Refused(503, UNABLE);
    const { id } = t;
    let now = this.kept(id);
    const asks = { n: 0 };
    try {
      if (!now.told && !now.flown.from.icao && !now.flown.to.icao)
        now = await this.read(t, asks, facts, await sheets());
      await this.takeIn(t, asks);
      now = this.kept(id);
      const kinds = search ? lacking(now) : [];
      if (kinds.length) await this.search(t, asks, now.flown, kinds);
      now = this.kept(id);
      if (undrawn(now).length) await this.draw(t, asks, now);
    } finally {
      this.clear(t.v.folder);
    }
  }
  private what = (asks: { n: number }) => (asks.n++ ? 'Charts, continued' : 'Charts');
  /** Removes the pictures Claude looked at. */
  private clear(dir: string): void {
    const sheets = join(dir, 'studio', 'sheets');
    if (existsSync(sheets))
      for (const n of readdirSync(sheets))
        if (n.startsWith(CHART_SHEET)) rmSync(join(sheets, n), { force: true });
  }

  // What was flown -------------------------------------------------------------------------------
  private async read(t: Turn, asks: { n: number }, facts: string, sheets: string[]): Promise<Kept> {
    const { id, v, step, talk } = t;
    const evidence = this.flights.evidence(id);
    const late = new Map(
      evidence.map(({ mark: m }) => [
        m.step,
        m.gameStartMs && m.appStartMs ? (m.gameStartMs - m.appStartMs) / 1000 : 0,
      ]),
    );
    let n = 0;
    const frames = async (
      list: readonly { seg: string; at: number; from: 'game' | 'app'; page?: string }[],
    ) => {
      step.say('Making pictures for Claude', null);
      const shown: Shown[] = [];
      const none: string[] = [];
      for (const f of list) {
        const out = `studio/sheets/${CHART_SHEET}f${++n}.jpg`;
        const take = v.takes.find((x) => x.seg === f.seg);
        const what = `${f.seg}, ${f.at.toFixed(0)} s, ${f.from === 'app' ? `the pilot’s app${f.page ? `, page ${f.page}` : ''}` : 'the simulator'}`;
        // A take is a name from a list, never a path of Claude's.
        const ok =
          take !== undefined &&
          f.at <= take.seconds &&
          (await takeFrame(this.config.tools, v.folder, { ...f, out }, late.get(f.seg) ?? 0, step));
        if (ok) shown.push({ file: out, what });
        else none.push(what);
      }
      return { shown, none };
    };
    // The app's own pages about the route, at the end of each visit: what was read there is what counted.
    const pages = evidence.flatMap((e) => {
      const rows = e.inputs.filter((r) => r.kind === 'page');
      const visits = rows.flatMap((r, i) => {
        const page = typeof r['to'] === 'string' ? r['to'] : '';
        const end = rows[i + 1]?.t ?? r.t + 5;
        return end - r.t < 1
          ? []
          : [{ page, at: Math.max(r.t, end - 0.7) + shiftOf(e.mark), seg: e.mark.step }];
      });
      return [
        ...['/flight/plan', '/flight/map'].flatMap((p) =>
          visits.filter((x) => x.page === p).slice(-4),
        ),
        ...['/ops/performance', '/ops/briefing'].flatMap((p) =>
          visits.filter((x) => x.page === p).slice(-1),
        ),
      ]
        .filter((x) => x.at > 0)
        .map((x) => ({ ...x, from: 'app' as const }));
    });
    const first = await frames(pages.slice(0, 12));
    const track = trackFacts(evidence.flatMap((e) => e.samples));
    let text = readPrompt(facts, track, sheets, first.shown);
    let session: Session | undefined;
    for (let round = 1; ; round++) {
      const a = await ask(this.config, v.folder, {
        ...{
          flight: id,
          kind: 'charts',
          what: this.what(asks),
          text,
          may: 'look',
          schema: readSchema,
          step,
          talk,
        },
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = readSchema.safeParse(a.data);
      if (!got.success) {
        if (round >= READS)
          throw new Error('Claude answered in a form the studio can’t use. Try again.');
        text = problemsOf(got.error);
        talk.again('That answer could not be read. Claude answers again.');
        continue;
      }
      const { want, flown, seen, say } = got.data;
      if (want.length && round < READS) {
        const more = await frames(want);
        text = moreFramesPrompt(more.shown, more.none, round === READS - 1);
        continue;
      }
      if (!flown.from.icao && !flown.to.icao)
        throw new Error(
          'Claude could not read from the footage which airports these are. Write them on the Charts page, and ask again.',
        );
      talk.say([say, seen].filter(Boolean).join('\n\n'));
      return this.keep(id, { flown, seen: seen.slice(0, 1500) });
    }
  }

  // What the user put in the folder ---------------------------------------------------------------
  /** Has Claude say which chart each file is. The files stay where and as they are; each is looked at once. */
  private async takeIn(t: Turn, asks: { n: number }): Promise<void> {
    const { id, v, step, talk } = t;
    const tools = this.config.tools;
    const dir = v.folder;
    const later = new Set<string>();
    for (let n = 0; ;) {
      const files = this.added(id, this.kept(id))
        .filter((a) => !later.has(a.file))
        .slice(0, AT_ONCE);
      if (!files.length) return;
      step.say('Looking at the charts you added', null);
      const sheets = new Map<string, { file: string; png: string; jpg: string; pages: number }>();
      const passed: { file: string; why: string }[] = [];
      for (const { file, bytes } of files) {
        const sheet = `added-${++n}`;
        const at = join('studio', 'sheets', `${CHART_SHEET}${sheet}`);
        const [png, jpg] = [join(dir, `${at}.png`), `studio/sheets/${CHART_SHEET}${sheet}.jpg`];
        let type: ReturnType<typeof typeOf>;
        try {
          type = typeOf(join(dir, file));
        } catch {
          later.add(file); // still being copied
          continue;
        }
        if (!type || bytes > MAX_CHART_BYTES) {
          passed.push({
            file,
            why: type
              ? 'It is larger than 40 MB. Save only the page with the chart.'
              : 'It is not a PDF, PNG or JPEG file.',
          });
          continue;
        }
        try {
          const pages = await chartPicture(tools, dir, file, png, 1, step);
          await toJpeg(tools, png, join(dir, jpg), '', step);
          sheets.set(sheet, { file, png, jpg, pages });
        } catch (e) {
          if (step.signal.aborted) throw e;
          passed.push({ file, why: `No picture could be made of it: ${said(e)}` });
        }
      }
      const now = this.kept(id);
      const answer = sheets.size ? await this.sort(t, asks, now, sheets) : [];
      const charts: Chart[] = [];
      for (const [sheet, s] of sheets) {
        const a = answer.find((x) => x.id === sheet);
        const kind = a?.purpose;
        if (!a || !kind || !openKinds(now).includes(kind)) {
          passed.push({ file: s.file, why: a?.why || 'Claude did not say which chart it is.' });
          continue;
        }
        if (charts.some((c) => c.kind === kind)) {
          passed.push({ file: s.file, why: `Another file shows it better. ${a.why}`.trim() });
          continue;
        }
        const icao = (kind.startsWith('departure') ? now.flown.from : now.flown.to).icao;
        const name = this.free(dir, `${icao.toLowerCase() || 'own'}-${SHORT[kind]}`);
        const picture = `assets/plain/${name}.png`;
        mkdirSync(join(dir, 'assets', 'plain'), { recursive: true });
        copyFileSync(s.png, join(dir, picture));
        charts.push({
          ...{ id: name, kind, title: a.title.trim().slice(0, 200) || basename(s.file) },
          ...{ source: a.publisher.trim().slice(0, 200), page: '', by: 'own', of: '' },
          ...{ file: s.file, picture, drawn: '', stand: '', crop: '' },
        });
      }
      const then = this.kept(id);
      this.keep(id, {
        list: [...then.list, ...charts],
        missing: then.missing.filter((m) => !charts.some((c) => c.kind === m.kind)),
        passed: this.passed(id, then, passed),
      });
      talk.say(
        [
          ...charts.map((c) => `- **${CHART_NAMES[c.kind]}:** ${basename(c.file)}`),
          ...passed.map((p) => `- Not used, ${basename(p.file)}: ${p.why}`),
        ].join('\n'),
      );
    }
  }
  private async sort(
    { id, v, step, talk }: Turn,
    asks: { n: number },
    now: Kept,
    sheets: ReadonlyMap<string, { file: string; jpg: string; pages: number }>,
  ) {
    let text = sortPrompt(
      now.flown,
      openKinds(now),
      [...sheets].map(([sheet, s]) => ({
        file: s.jpg,
        what: `"${sheet}", from ${JSON.stringify(basename(s.file))}${s.pages > 1 ? `, page 1 of ${s.pages}` : ''}`,
      })),
      trackFacts(this.flights.evidence(id).flatMap((e) => e.samples)),
    );
    let session: Session | undefined;
    for (let round = 1; round <= SORTS; round++) {
      const a = await ask(this.config, v.folder, {
        ...{
          flight: id,
          kind: 'charts',
          what: this.what(asks),
          text,
          may: 'look',
          schema: sortSchema,
          step,
          talk,
        },
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = sortSchema.safeParse(a.data);
      if (got.success) {
        talk.say(got.data.say);
        return got.data.files;
      }
      text = problemsOf(got.error);
      if (round < SORTS) talk.again('That answer could not be read. Claude answers again.');
    }
    throw new Error('Claude answered in a form the studio can’t use. Try again.');
  }

  // Where the charts are ---------------------------------------------------------------------------
  private async search(t: Turn, asks: { n: number }, flown: Flown, kinds: readonly ChartKind[]) {
    const { id, v, step, talk } = t;
    // The user's own account elsewhere may know the publisher's link: then nobody has to search.
    const links = await this.official(flown, kinds, step.signal).catch(
      (e: unknown): OfficialLink[] => {
        if (step.signal.aborted) throw e;
        return [];
      },
    );
    const given = await this.fetch(
      t,
      flown,
      links.map((l) => ({ ...l, source: new URL(l.url).hostname, page: '' })),
    );
    let open = kinds.filter((k) => !given.got.has(k));
    if (!open.length) return;
    let text = searchPrompt(flown, open);
    let session: Session | undefined;
    const missing = new Map<ChartKind, string>();
    const web = this.config.settings.may.web !== 'off';
    if (!web) for (const k of open) missing.set(k, NO_WEB);
    for (let round = 1; web && open.length && round <= SEARCHES; round++) {
      const a = await ask(this.config, v.folder, {
        ...{
          flight: id,
          kind: 'charts',
          what: this.what(asks),
          text,
          may: 'web',
          schema: linksSchema,
          step,
          talk,
        },
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = linksSchema.safeParse(a.data);
      if (!got.success) {
        text = problemsOf(got.error);
        talk.again('That answer could not be read. Claude answers again.');
        continue;
      }
      for (const m of got.data.missing) if (open.includes(m.kind)) missing.set(m.kind, m.why);
      const offered = open.flatMap((k) =>
        got.data.charts.filter((c) => c.kind === k).slice(0, EACH),
      );
      const { got: there, failed } = await this.fetch(t, flown, offered);
      for (const f of failed) if (!there.has(f.kind)) missing.set(f.kind, f.why);
      open = open.filter((k) => !there.has(k));
      talk.say(
        [got.data.say, ...failed.map((f) => `- ${CHART_NAMES[f.kind]}: ${f.why}`)].join('\n'),
      );
      const again = failed.filter((f) => open.includes(f.kind));
      if (!again.length) break;
      text = searchAgainPrompt(again.map((f) => `${f.kind}, ${f.title}: ${f.error}`));
      if (round < SEARCHES)
        talk.again('Some charts could not be downloaded. Is there another link?');
    }
    const now = this.kept(id);
    this.keep(id, {
      missing: [
        ...now.missing.filter((m) => !kinds.includes(m.kind)),
        ...open.map((kind) => ({
          kind,
          why: (missing.get(kind) ?? 'No official chart was found.').slice(0, 400),
        })),
      ],
    });
  }
  private async fetch(
    { id, v, step }: Turn,
    flown: Flown,
    list: readonly { kind: ChartKind; title: string; source: string; page: string; url: string }[],
  ) {
    const got = new Set<ChartKind>();
    const failed: { kind: ChartKind; title: string; why: string; error: string }[] = [];
    const urls = new Set<string>();
    const wanted = list.filter((c) => !urls.has(c.url) && urls.add(c.url));
    if (!wanted.length) return { got, failed };
    const icao = (k: ChartKind) => (k.startsWith('departure') ? flown.from : flown.to).icao;
    const files = await fetchCharts(
      this.config.tools,
      v.folder,
      wanted.map((c) => ({ name: `${icao(c.kind).toLowerCase()}-${SHORT[c.kind]}`, url: c.url })),
      step,
    );
    const charts: Chart[] = [];
    for (const [i, c] of wanted.entries()) {
      const f = files[i];
      if (!f?.ok) {
        const error = f?.error ?? 'nothing came';
        failed.push({
          ...{ kind: c.kind, title: c.title, error },
          why: `“${c.title.slice(0, 120)}” could not be downloaded: ${error.slice(0, 200)}.`,
        });
        continue;
      }
      got.add(c.kind);
      charts.push({
        ...{ id: f.name, kind: c.kind, title: c.title.trim().slice(0, 200) },
        ...{ source: c.source.trim().slice(0, 200), page: webPage(c.page), by: 'found' },
        ...{ of: askedFor(flown, c.kind), file: f.file, picture: f.picture },
        ...{ drawn: '', stand: '', crop: '' },
      });
    }
    if (charts.length) {
      const now = this.kept(id);
      this.keep(id, {
        list: [...now.list, ...charts],
        missing: now.missing.filter((m) => !got.has(m.kind)),
      });
    }
    return { got, failed };
  }

  // Where the route lies ---------------------------------------------------------------------------
  private async draw(t: Turn, asks: { n: number }, now: Kept): Promise<void> {
    const { id, v, step, talk } = t;
    const tools = this.config.tools;
    const dir = v.folder;
    let pictureNo = 0;
    const jpeg = (chart: string) => `studio/sheets/${CHART_SHEET}${chart}-${++pictureNo}.jpg`;
    /** The chart or a part of it, enlarged to what Claude can see. */
    const grid = async (c: Chart, size: readonly [number, number], area: string) => {
      const [w = size[0], h = size[1]] = area ? area.split(':').map(Number) : size;
      const scale = Math.min(3, 1800 / Math.max(1, w, h));
      const out = jpeg(c.id);
      await chartGrid(tools, dir, join(dir, c.picture), { area, scale, out: join(dir, out) }, step);
      return out;
    };
    const sheets = new Map<string, Sheet>();
    step.say('Making pictures of the charts for Claude', null);
    for (const chart of undrawn(now)) {
      const size = await pictureSize(tools, join(dir, chart.picture));
      // The sheet of a chart that was chosen before stays: a cut may show it.
      const pdf = extname(chart.file) === '.pdf' && !chart.crop;
      const pages = pdf
        ? await chartPicture(tools, dir, chart.file, join(dir, chart.picture), 1, step)
        : 1;
      sheets.set(chart.id, { chart, size, pages, file: await grid(chart, size, '') });
    }
    let text = drawPrompt(
      now.flown,
      [...sheets.values()],
      trackFacts(this.flights.evidence(id).flatMap((e) => e.samples)),
    );
    let session: Session | undefined;
    /** What was drawn last, so that a chart is drawn and shown again only when it changes. */
    const drawn = new Map<string, { spec: string; crop: string; out: string }>();
    let answer: readonly Verdict[] = [];
    for (let round = 1; round <= DRAWS; round++) {
      const a = await ask(this.config, dir, {
        ...{
          flight: id,
          kind: 'charts',
          what: this.what(asks),
          text,
          may: 'look',
          schema: drawSchema,
          step,
          talk,
        },
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = drawSchema.safeParse(a.data);
      if (!got.success) {
        text = problemsOf(got.error);
        talk.again('That answer could not be read. Claude answers again.');
        continue;
      }
      const shown: Shown[] = [];
      const wrong: string[] = [];
      const attempt = async (name: string, work: () => Promise<void>) => {
        try {
          await work();
        } catch (e) {
          if (step.signal.aborted) throw e;
          wrong.push(`${name}: ${said(e).slice(0, 300)}`);
        }
      };
      for (const l of got.data.look) {
        const s = sheets.get(l.id);
        if (!s) {
          wrong.push(`${l.id}: there is no such chart`);
          continue;
        }
        await attempt(`${l.id} ${l.area}`, async () => {
          step.say('Making pictures of the charts for Claude', null);
          let { size } = s;
          if (l.page !== null && l.page <= s.pages && s.pages > 1) {
            // Another page takes the place of the first: it is the one that is drawn on then.
            await chartPicture(tools, dir, s.chart.file, join(dir, s.chart.picture), l.page, step);
            size = await pictureSize(tools, join(dir, s.chart.picture));
            sheets.set(l.id, { ...s, size });
            drawn.delete(l.id);
          }
          const file = await grid(s.chart, size, l.area);
          shown.push({
            file,
            what: `"${l.id}"${l.page === null ? '' : `, page ${l.page}`}${l.area ? `, ${l.area}` : ', whole'}, ${size[0]} by ${size[1]} pixels`,
          });
        });
      }
      answer = got.data.charts.filter((c) => sheets.has(c.id));
      for (const c of answer) {
        const s = sheets.get(c.id);
        if (!s || (!c.use && s.chart.by === 'found')) continue;
        const drawing = this.drawing(s, c, standOn(now.flown, s.chart.kind));
        // With the crop: a chart with nothing drawn on it changes by that alone.
        const spec = JSON.stringify([drawing, c.crop]);
        if (drawn.get(c.id)?.spec === spec) continue;
        await attempt(c.id, async () => {
          if (typeof drawing === 'string') throw new Error(drawing);
          const crop = c.crop || `${s.size[0]}:${s.size[1]}:0:0`;
          const out = jpeg(c.id);
          const name = drawing ? drawing.out.replace(/\.png$/, '') : '';
          step.say(isGround(s.chart.kind) ? 'Cutting out the chart' : 'Drawing the route', null);
          drawn.delete(c.id);
          if (drawing) await drawChart(tools, dir, name, drawing, step);
          await toJpeg(
            tools,
            join(dir, drawing ? `assets/${drawing.out}` : s.chart.picture),
            join(dir, out),
            crop,
            step,
          );
          drawn.set(c.id, { spec, crop, out: drawing ? `assets/${drawing.out}` : '' });
          shown.push({ file: out, what: `"${c.id}" as the film shows it` });
        });
      }
      const open = shown.length > 0 || wrong.length > 0;
      if (!open && got.data.done) {
        talk.say(
          [got.data.say, ...answer.map((c) => `- **${this.title(sheets, c)}:** ${c.why}`)].join(
            '\n',
          ),
        );
        break;
      }
      text = drawAgainPrompt(
        shown,
        wrong.length || shown.length
          ? wrong
          : ['Not every chart you use has been seen with its drawing'],
        round >= DRAWS - 1,
      );
    }
    if (!answer.length) throw new Error('Claude did not say which charts fit. Try again.');
    this.settle(id, dir, now.flown, sheets, answer, drawn);
  }
  private title = (sheets: ReadonlyMap<string, Sheet>, c: Verdict) =>
    sheets.get(c.id)?.chart.title.replaceAll('*', '') ?? c.id;
  /** What is drawn on a chart: null when nothing is, or in words why it can't be. */
  private drawing({ chart, size: [w, h] }: Sheet, c: Verdict, stand: string) {
    const [cw = w, ch = h, cx = 0, cy = 0] = c.crop ? c.crop.split(':').map(Number) : [];
    if (cw < 50 || ch < 50 || cx + cw > w || cy + ch > h)
      return `the crop ${c.crop} is not W:H:X:Y inside ${w} by ${h}`;
    const ground = isGround(chart.kind);
    // On an airport chart the ring is for the stand, never the runway. Without a stand it is shown as it is.
    if (ground && !(stand && c.stand)) return null;
    // The ring is for the landing runway: never on the way out.
    const [a, b] = ground ? [c.stand, c.stand] : chart.kind === 'departure' ? [] : c.runway;
    if (!ground && c.route.length < 2) return 'the flown route needs two points or more';
    return {
      ...{
        image: chart.picture.replace(/^assets\//, ''),
        out: `${drawingOf(chart, stand)}.png`,
      },
      ...(c.crop ? { crop: c.crop } : {}),
      route: ground ? (false as const) : c.route.map((p) => [p.x, p.y, p.name] as const),
      runway:
        a && b
          ? ([
              [a.x, a.y],
              [b.x, b.y],
            ] as const)
          : (false as const),
    };
  }
  /** Keeps the charts that fit, with their drawings. Those that were downloaded only to look at are removed. */
  private settle(
    id: string,
    dir: string,
    flown: Flown,
    sheets: ReadonlyMap<string, Sheet>,
    answer: readonly Verdict[],
    drawn: ReadonlyMap<string, { crop: string; out: string }>,
  ): void {
    const now = this.kept(id);
    const verdict = new Map(answer.map((c) => [c.id, c]));
    const missing = [...now.missing];
    const list = now.list.flatMap((c): Chart[] => {
      const v = verdict.get(c.id);
      if (!v || !sheets.has(c.id)) return [c];
      const stand = standOn(flown, c.kind);
      // It was chosen before, and only the stand was looked for: it is never removed for that.
      if (!v.use && c.crop) return [{ ...c, drawn: '', stand }];
      if (!v.use && c.by === 'found') {
        for (const f of [
          c.file,
          c.picture,
          ...[c.id, drawingOf(c, stand)].flatMap((n) => [
            `assets/${n}.png`,
            `assets/${n}.png.json`,
            `assets/${n}.chart.json`,
          ]),
        ])
          rmSync(join(dir, f), { force: true });
        return [];
      }
      const d = drawn.get(c.id);
      if (!d) return [c];
      return [{ ...c, crop: d.crop, drawn: d.out, stand }];
    });
    for (const s of sheets.values()) {
      const { kind } = s.chart;
      if (list.some((c) => c.kind === kind) || missing.some((m) => m.kind === kind)) continue;
      const why = verdict.get(s.chart.id)?.why ?? '';
      missing.push({
        kind,
        why: `What was found is not the chart of this flight. ${why}`.trim().slice(0, 400),
      });
    }
    this.keep(id, { list, missing });
  }
}
