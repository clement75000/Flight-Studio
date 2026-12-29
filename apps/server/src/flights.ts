import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { basename, extname, join, resolve, sep, win32 } from 'node:path';
import { z } from 'zod';
import {
  choiceSchema,
  coverOf,
  changesIn,
  critiqueSchema,
  cutFound,
  decided,
  edlSchema,
  frameSchema,
  inputSchema,
  LANDING_STEPS,
  markSchema,
  momentsOf,
  outlineOf,
  phasesInTake,
  profileOf,
  pageOfChanges,
  proposalSchema,
  sampleSchema,
  shiftOf,
  shotPlanSchema,
  shotSchema,
  spentRowSchema,
  changedByHand,
  formatSchema,
  type Format,
  styleOfferSchema,
  withIds,
  type BestTake,
  type Choice,
  type Cut,
  type CutFound,
  type FlightSummary,
  type FlightView,
  type Frame,
  type Health,
  type LandingStep,
  type Proposal,
  type ShotPlan,
  type Spent,
  type TakeEvidence,
  type TakeInfo,
  type TakeMark,
} from '@flight-studio/core';
import type { Step } from '@flight-studio/media';
import { cameraChanges } from './camera';
import { readJson, writeWhole, type Config } from './config';
import { cameraIn, bringCut, cutOf, filmsOf } from './bring-cut';
import { COVER } from './cover';
import { subtitlesSchema, writtenBy } from './subtitles';
import { Refused } from './refused';

/** Footage still to copy from another disk; `to` is inside the flight's folder. */
export interface Copy {
  take: string;
  from: string;
  to: string;
}
interface Meta {
  title: string;
  at: number;
  origin: string | null;
  story: string;
  /** What the pilot said the film is about. */
  brief: string;
  /** A copy: changing the format later changes no film that was made with it. */
  format: Format | null;
  /** What Claude still does by itself after landing, and why it does not (ADR 0010). */
  landing: readonly LandingStep[];
  held: string;
  /** Claude made the cut by itself and nobody has looked at it yet. */
  fresh: boolean;
  /** The frame the user chose to stand for the flight. */
  cover: Frame | null;
}
export interface Found {
  readonly kind: 'session' | 'sim-pilot' | 'video';
  readonly title: string;
  readonly folder: string;
  readonly takes: readonly {
    readonly name: string;
    readonly file: string;
    readonly bytes: number;
  }[];
  /** The cut that folder holds, or why it can't be opened. */
  readonly cut: CutFound | null;
  readonly trouble: string;
  /** Films already rendered there. */
  readonly films: readonly string[];
}

/** A shot the live director asked for, and for whom. */
const orderSchema = z.object({ at: z.number(), id: z.string(), by: z.enum(['auto', 'pilot']) });

/** Editing files removed to free space, with the length of each take: its video files no longer tell. */
const freedSchema = z.object({
  bytes: z.number(),
  sheets: z.boolean().default(false),
  takes: z.record(z.string(), z.number()),
});
export type Freed = z.infer<typeof freedSchema>;
/** What the last render was made of: the cut, what was laid on it, and the credit that asks for. */
export const renderedSchema = z.object({
  revision: z.string(),
  sound: z.string().default(''),
  credit: z.string().default(''),
  /** Where music that is too short for the film ends. */
  musicEnds: z.number().nullable().default(null),
  /** Null when it has none, and missing in what version 0.1.1 wrote. */
  subtitles: subtitlesSchema.nullable().optional(),
  /** Of the film, to know whether it is still the one that was rendered. */
  bytes: z.number().default(0),
});

const VIDEO = new Set(['.mp4', '.mkv', '.mov', '.webm', '.avi']);
const NAME = /^[A-Za-z0-9][\w.-]{0,100}$/;
const names = (d: string): string[] => {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
};
export const bytes = (f: string): number => {
  try {
    return statSync(f).size;
  } catch {
    return 0;
  }
};

const mtime = (f: string): number => {
  try {
    return Math.round(statSync(f).mtimeMs);
  } catch {
    return 0;
  }
};

/** A path as File Explorer copies it, with quotes. */
const unquoted = (path: string): string => path.trim().replace(/^"|"$/g, '');
/** Whether a path names another computer, however it is written: Windows signs in there just to look at it. */
export const onNetwork = (path: string): boolean =>
  win32.resolve(unquoted(path)).startsWith('\\\\');

/** The good lines of a JSON-lines file: a torn or odd line is skipped, never fatal. */
export function readLines<T extends z.ZodType>(file: string, schema: T): z.infer<T>[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((l) => {
    if (!l.trim()) return [];
    try {
      const r = schema.safeParse(JSON.parse(l));
      return r.success ? [r.data] : [];
    } catch {
      return [];
    }
  });
}

export class Flights {
  constructor(private readonly config: Config) {}

  folder(id: string): string {
    if (!NAME.test(id)) throw new Refused(404, 'There is no such flight.');
    const library = resolve(this.config.library);
    const dir = resolve(library, id);
    // The name allows no way out; this holds even if that rule changes. A disk's root ends with its separator.
    if (!dir.startsWith(library.endsWith(sep) ? library : library + sep))
      throw new Refused(404, 'There is no such flight.');
    if (!existsSync(join(dir, 'studio', 'flight.json')))
      throw new Refused(404, 'There is no such flight.');
    return dir;
  }

  /** A file inside a flight's folder, or a refusal. Links that lead outside are refused too. */
  file(id: string, path: string): string {
    const root = realpathSync(this.folder(id));
    const full = resolve(root, path);
    if (
      !full.startsWith(root + sep) ||
      !existsSync(full) ||
      !realpathSync(full).startsWith(root + sep)
    )
      throw new Refused(404, 'That file is not in this flight.');
    return full;
  }

  create(title: string, origin: string | null = null, at = Date.now()): string {
    const clean = title.trim().slice(0, 80) || 'Flight';
    const slug =
      clean
        .normalize('NFKD')
        .replace(/[^\w]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 40) || 'flight';
    const base = `${new Date(at).toLocaleDateString('sv-SE')}-${slug}`;
    let id = base;
    for (let n = 2; existsSync(join(this.config.library, id)); n++) id = `${base}-${n}`;
    mkdirSync(join(this.config.library, id, 'studio'), { recursive: true });
    writeWhole(
      join(this.config.library, id, 'studio', 'flight.json'),
      JSON.stringify({ title: clean, at, origin, story: '' } satisfies Partial<Meta>, null, 2),
    );
    return id;
  }

  meta(id: string): Meta {
    const m = readJson(join(this.folder(id), 'studio', 'flight.json')) as Partial<Meta> | null;
    return {
      title: m?.title ?? id,
      at: m?.at ?? 0,
      origin: m?.origin ?? null,
      story: m?.story ?? '',
      brief: typeof m?.brief === 'string' ? m.brief : '',
      format: formatSchema.safeParse(m?.format).data ?? null,
      landing: Array.isArray(m?.landing) ? LANDING_STEPS.filter((s) => m.landing?.includes(s)) : [],
      held: typeof m?.held === 'string' ? m.held : '',
      fresh: m?.fresh === true,
      cover: frameSchema.safeParse(m?.cover).data ?? null,
    };
  }
  /** The format with this id, as it reads now. One that is gone stays as the flight has it. */
  format(id: string | null, flight?: string): Format | null {
    if (!id) return null;
    const had = flight ? this.meta(flight).format : null;
    const now = this.config.settings.formats.find((f) => f.id === id);
    if (!now && had?.id !== id) throw new Refused(404, 'That format is not there any more.');
    return now ?? had;
  }
  setMeta(id: string, change: Partial<Meta>): void {
    writeWhole(
      join(this.folder(id), 'studio', 'flight.json'),
      JSON.stringify({ ...this.meta(id), ...change }, null, 2),
    );
  }

  ids(): string[] {
    if (!this.config.settings.library) return [];
    return names(this.config.library).filter(
      (n) => NAME.test(n) && existsSync(join(this.config.library, n, 'studio', 'flight.json')),
    );
  }
  list(): FlightSummary[] {
    return this.ids()
      .map((n) => this.summary(n))
      .sort((a, b) => b.at - a.at);
  }

  marks(id: string): TakeMark[] {
    const all = new Map(
      readLines(join(this.folder(id), 'marks.jsonl'), markSchema).map((m) => [m.step, m]),
    );
    return [...all.values()]
      .filter((m) => NAME.test(m.step))
      .sort((a, b) => a.startMs - b.startMs || a.step.localeCompare(b.step));
  }

  addMarks(id: string, marks: readonly TakeMark[]): void {
    const file = join(this.folder(id), 'marks.jsonl');
    const now = existsSync(file) ? readFileSync(file, 'utf8').trimEnd() : '';
    if (marks.length)
      writeWhole(
        file,
        `${[...(now ? [now] : []), ...marks.map((m) => JSON.stringify(m))].join('\n')}\n`,
      );
  }
  /** Takes a segment out of the list of takes. Its files stay. */
  dropMark(id: string, take: string): void {
    const file = join(this.folder(id), 'marks.jsonl');
    writeWhole(
      file,
      readLines(file, markSchema.loose())
        .filter((m) => m.step !== take)
        .map((m) => `${JSON.stringify(m)}\n`)
        .join(''),
    );
  }

  takes(id: string): TakeInfo[] {
    const dir = this.folder(id);
    const waiting = this.copies(dir);
    const freed = this.freed(id)?.takes ?? {};
    return this.marks(id)
      .filter(
        (m) =>
          existsSync(join(dir, 'video', m.step, 'game.mkv')) ||
          existsSync(join(dir, 'segments', `${m.step}.game.mp4`)) ||
          this.source(dir, m.step) ||
          waiting.some((w) => w.take === m.step),
      )
      .map((m) => {
        const files = readJson(join(dir, 'studio', 'takes', `${m.step}.json`)) as {
          seconds: number;
          every: number;
          count: number;
        } | null;
        const health =
          (readJson(join(dir, 'studio', 'health', `${m.step}.json`)) as { health?: Health } | null)
            ?.health ?? null;
        return {
          seg: m.step,
          ready: files !== null,
          health,
          seconds:
            files?.seconds ??
            health?.seconds ??
            freed[m.step] ??
            Math.max(0, ((m.endMs ?? m.startMs) - m.startMs) / 1000),
          hasApp:
            existsSync(join(dir, 'video', m.step, 'app.mkv')) ||
            existsSync(join(dir, 'segments', `${m.step}.pip.mp4`)),
          camera: cameraChanges(dir, m.step),
          thumbs: files ? { every: files.every, count: files.count } : null,
          freed: files === null && Object.hasOwn(freed, m.step),
        };
      });
  }

  // Editing files that were removed (ADR 0008) ----------------------------------------------------
  freed(id: string): Freed | null {
    const r = freedSchema.safeParse(readJson(join(this.folder(id), 'studio', 'freed.json')));
    return r.success ? r.data : null;
  }
  setFreed(id: string, freed: Freed | null): void {
    const file = join(this.folder(id), 'studio', 'freed.json');
    if (freed) writeWhole(file, JSON.stringify(freed, null, 2));
    else rmSync(file, { force: true });
  }
  /** Flights whose preparation was cut short. Not those whose editing files were removed on purpose. */
  unprepared(): string[] {
    return this.list()
      .filter((f) => f.stage === 'recorded' && this.takes(f.id).some((t) => !t.ready && !t.freed))
      .map((f) => f.id);
  }

  /** The video a take was brought in from, when it was not recorded here. */
  source(dir: string, take: string): string | null {
    const f = names(join(dir, 'studio', 'source')).find(
      (n) => !n.endsWith('.part') && n.slice(0, -extname(n).length) === take,
    );
    return f ? join(dir, 'studio', 'source', f) : null;
  }

  summary(id: string): FlightSummary {
    const dir = this.folder(id);
    const meta = this.meta(id);
    const takes = this.takes(id);
    const poster = takes.find((t) =>
      existsSync(join(dir, 'studio', 'takes', `${t.seg}.poster.jpg`)),
    );
    const stage = names(join(dir, 'publish')).some((n) => n.endsWith('.md'))
      ? 'published'
      : existsSync(join(dir, 'final.mp4'))
        ? 'rendered'
        : existsSync(join(dir, 'edl.json'))
          ? 'cut'
          : takes.length === 0
            ? 'empty'
            : takes.every((t) => t.ready)
              ? 'ready'
              : 'recorded';
    return {
      id,
      title: meta.title,
      at: meta.at,
      origin: meta.origin,
      seconds: takes.reduce((a, t) => a + t.seconds, 0),
      stage,
      poster: poster ? `studio/takes/${poster.seg}.poster.jpg` : null,
      outline: ['empty', 'recorded'].includes(stage) ? [] : this.outline(id, takes),
      cover: poster ? mtime(join(dir, COVER)) : null,
      freed: takes.some((t) => t.freed) ? Math.max(1, this.freed(id)?.bytes ?? 0) : 0,
      landing: meta.landing,
      held: stage === 'ready' ? meta.held : '',
      fresh: meta.fresh && (stage === 'cut' || stage === 'rendered'),
      changes: changesIn(this.proposal(id)),
      changesOn: pageOfChanges(this.proposal(id)),
    };
  }

  private readonly outlines = new Map<string, { of: string; line: number[] }>();
  /** Read from the logs once: they don't change after the flight. */
  private outline(id: string, takes: readonly TakeInfo[]): number[] {
    const dir = join(this.folder(id), 'logs');
    const of = JSON.stringify([
      takes.map((t) => [t.seg, t.seconds]),
      names(dir)
        .filter((n) => n.endsWith('.jsonl'))
        .map((n) => [n, mtime(join(dir, n))]),
    ]);
    const known = this.outlines.get(id);
    if (known?.of === of) return known.line;
    const line = outlineOf(
      takes,
      this.evidence(id).flatMap((e) => profileOf(e)),
    );
    this.outlines.set(id, { of, line });
    return line;
  }
  /** The frame for the flight's large picture: the one the user chose, or the best there is. */
  coverFrame(id: string): Frame | null {
    return this.meta(id).cover ?? coverOf(this.evidence(id), this.cut(id)?.clips ?? []);
  }
  setCover(id: string, cover: Frame): void {
    this.setMeta(id, { cover });
    rmSync(join(this.folder(id), COVER), { force: true });
  }

  evidence(id: string): TakeEvidence[] {
    const dir = this.folder(id);
    const seconds = new Map(this.takes(id).map((t) => [t.seg, t.seconds]));
    const speechRow = (x: unknown) =>
      x as { from: number; to: number; text: string; doubt?: string };
    return this.marks(id)
      .filter((m) => seconds.has(m.step))
      .map((mark) => {
        const at = (n: string) => join(dir, 'logs', `${mark.step}.${n}.jsonl`);
        const health = readJson(join(dir, 'studio', 'health', `${mark.step}.json`)) as {
          freezes?: { at: number; ms: number }[];
        } | null;
        const speech = readJson(join(dir, 'studio', 'takes', `${mark.step}.speech.json`));
        return {
          mark,
          duration: seconds.get(mark.step) ?? 0,
          samples: readLines(at('telemetry'), sampleSchema),
          shots: readLines(at('shots'), shotSchema),
          inputs: readLines(at('inputs'), inputSchema),
          pilotMarks: readLines(at('marks'), sampleSchema.pick({ at: true })).map((x) => x.at),
          freezes: health?.freezes ?? [],
          speech: Array.isArray(speech)
            ? speech.map(speechRow).filter((s) => !s.doubt && s.text.trim().length > 2)
            : [],
        };
      });
  }

  best(id: string): BestTake[] {
    return this.evidence(id).flatMap((e) =>
      e.shots
        .filter((s) => s.keep === 'must')
        .map((s) => ({
          id: `${e.mark.step}@${s.t0}`,
          seg: e.mark.step,
          t0: s.t0 + shiftOf(e.mark),
          t1: s.t1 + shiftOf(e.mark),
          title: s.what,
        })),
    );
  }

  // The live director -----------------------------------------------------------------------------
  /** Gives the shot plan made before the flight, and what it cost, to the flight it was made for. */
  adoptPlan(id: string): void {
    const next = join(this.config.data, 'next');
    // What was said about it too. Copied, as the flight may be on another disk.
    const chats = join(next, 'studio', 'chats');
    for (const n of names(chats)) {
      mkdirSync(join(this.folder(id), 'studio', 'chats'), { recursive: true });
      copyFileSync(join(chats, n), join(this.folder(id), 'studio', 'chats', n));
    }
    rmSync(chats, { recursive: true, force: true });
    const plan = shotPlanSchema.safeParse(readJson(join(next, 'studio', 'shotplan.json')));
    if (!plan.success) return;
    const dir = join(this.folder(id), 'studio');
    writeWhole(join(dir, 'shotplan.json'), JSON.stringify(plan.data, null, 2));
    try {
      appendFileSync(
        join(dir, 'spent.jsonl'),
        readFileSync(join(next, 'studio', 'spent.jsonl'), 'utf8'),
      );
    } catch {
      /* it cost nothing */
    }
    rmSync(next, { recursive: true, force: true });
  }
  plan(id: string): ShotPlan | null {
    const r = shotPlanSchema.safeParse(readJson(join(this.folder(id), 'studio', 'shotplan.json')));
    return r.success ? r.data : null;
  }
  /**
   * The skill locks every shot that played to its end into the cut, as the pilot's own choice. Those Auto
   * played are only good footage: an hour of Auto must not become an hour of film.
   */
  softenAuto(id: string): void {
    const dir = join(this.folder(id), 'logs');
    for (const mark of this.marks(id)) {
      const auto = readLines(join(dir, `${mark.step}.director.jsonl`), orderSchema).filter(
        (o) => o.by === 'auto',
      );
      const file = join(dir, `${mark.step}.shots.jsonl`);
      if (!auto.length || !existsSync(file)) continue;
      const rows = readLines(file, shotSchema.loose());
      const next = rows.map((r) =>
        r.keep === 'must' &&
        auto.some((o) => o.id === r['preset'] && Math.abs(mark.startMs + r.t0 * 1000 - o.at) < 8000)
          ? { ...r, keep: 'pick' }
          : r,
      );
      writeWhole(file, next.map((r) => `${JSON.stringify(r)}\n`).join(''));
    }
  }

  // The cut -------------------------------------------------------------------------------------
  cut(id: string): Cut | null {
    const file = join(this.folder(id), 'edl.json');
    if (!existsSync(file)) return null;
    const r = edlSchema.safeParse(readJson(file));
    if (!r.success)
      throw new Refused(
        422,
        `edl.json can't be read as a cut: ${r.error.issues[0]?.path.join('.') ?? ''}`,
      );
    return withIds(r.data);
  }
  revision(id: string): string {
    try {
      return createHash('sha256')
        .update(readFileSync(join(this.folder(id), 'edl.json')))
        .digest('hex')
        .slice(0, 16);
    } catch {
      return '';
    }
  }
  /** Saves a cut over the version the editor started from. The one before it goes to studio/history. */
  saveCut(id: string, cut: Cut, revision: string | null): string {
    const dir = this.folder(id);
    const file = join(dir, 'edl.json');
    if (revision !== null && revision !== this.revision(id))
      throw new Refused(409, 'The cut was changed somewhere else since you opened it.');
    if (existsSync(file)) {
      mkdirSync(join(dir, 'studio', 'history'), { recursive: true });
      copyFileSync(file, join(dir, 'studio', 'history', `edl-${Date.now()}.json`));
    }
    writeWhole(file, `${JSON.stringify(cut, null, 2)}\n`);
    // Another cut altogether: what was changed in the one before says nothing about this one.
    if (revision === null) this.leftByClaude(id, null);
    return this.revision(id);
  }

  proposal(id: string): Proposal | null {
    const r = proposalSchema.safeParse(readJson(join(this.folder(id), 'studio', 'proposal.json')));
    return r.success ? r.data : null;
  }
  // What the house style is learned from --------------------------------------------------------
  choices(id: string): Choice[] {
    return readLines(join(this.folder(id), 'studio', 'choices.jsonl'), choiceSchema);
  }
  /** Keeps the cut as Claude left it, to know later what the user changed by hand; null forgets it. */
  leftByClaude(id: string, cut: Cut | null): void {
    const file = join(this.folder(id), 'studio', 'by-claude.json');
    if (cut) writeWhole(file, JSON.stringify(cut));
    else rmSync(file, { force: true });
  }
  byClaude(id: string): Cut | null {
    const r = edlSchema.safeParse(readJson(join(this.folder(id), 'studio', 'by-claude.json')));
    return r.success ? withIds(r.data) : null;
  }
  /** What the user changed in the cut themselves since the house style was last looked at. */
  byHand(id: string): string[] {
    const [claude, now] = [this.byClaude(id), this.cut(id)];
    return claude && now ? changedByHand(claude, now) : [];
  }
  /** Answers with their time, which they are taken back by. */
  addChoices(id: string, rows: readonly Omit<Choice, 'at'>[]): number {
    const at = Date.now();
    appendFileSync(
      join(this.folder(id), 'studio', 'choices.jsonl'),
      rows.map((r) => `${JSON.stringify({ at, ...r })}\n`).join(''),
    );
    return at;
  }
  takeBackChoices(id: string, at: number): void {
    writeWhole(
      join(this.folder(id), 'studio', 'choices.jsonl'),
      this.choices(id)
        .filter((c) => c.at !== at || c.did !== 'rejected')
        .map((c) => `${JSON.stringify(c)}\n`)
        .join(''),
    );
  }

  spent(id: string): Spent {
    const rows = readLines(join(this.folder(id), 'studio', 'spent.jsonl'), spentRowSchema);
    return {
      requests: new Set(rows.map((r) => r.at)).size,
      tokens: rows.reduce((a, r) => a + r.tokens, 0),
      cost: rows.reduce((a, r) => a + r.cost, 0),
      rows,
    };
  }

  /** Names what is laid on the film's sound; empty when nothing is. `Sound` knows. */
  laidOn: (id: string) => string = () => '';
  /** The pictures of a cut's title page and end screen, and why there can be none. `Bookends` knows. */
  screensOf: (dir: string, takes: readonly TakeInfo[], cut: Cut | null) => FlightView['screens'] =
    () => ({ title: null, end: null });
  noOpener: () => string = () => '';

  view(id: string): FlightView {
    const dir = this.folder(id);
    const evidence = this.evidence(id);
    const takes = this.takes(id);
    const cut = this.cut(id);
    const revision = this.revision(id);
    const critique = critiqueSchema.safeParse(readJson(join(dir, 'studio', 'critique.json')));
    const style = styleOfferSchema.safeParse(readJson(join(dir, 'studio', 'style.json')));
    const rendered = renderedSchema.safeParse(readJson(join(dir, 'studio', 'rendered.json')));
    const subtitles = rendered.success ? writtenBy(dir, rendered.data.subtitles) : null;
    return {
      ...this.summary(id),
      folder: dir,
      brief: this.meta(id).brief,
      format: this.meta(id).format,
      choices: decided(this.choices(id)) + this.byHand(id).length,
      styleOffer: style.success ? style.data : null,
      takes,
      moments: evidence.flatMap(momentsOf),
      profile: evidence.flatMap((e) => profileOf(e)),
      phases: evidence.flatMap(phasesInTake),
      best: this.best(id),
      story: this.meta(id).story,
      cut,
      screens: this.screensOf(dir, takes, cut),
      noOpener: this.noOpener(),
      revision,
      proposal: this.proposal(id),
      critique: critique.success ? critique.data : null,
      films: ['final.mp4']
        .filter((f) => existsSync(join(dir, f)))
        .map((f) => ({
          file: f,
          bytes: bytes(join(dir, f)),
          at: statSync(join(dir, f)).mtimeMs,
          current:
            rendered.success &&
            rendered.data.revision === revision &&
            rendered.data.sound === this.laidOn(id),
          musicEnds: rendered.success ? rendered.data.musicEnds : null,
          subtitles: subtitles && existsSync(join(dir, subtitles.file)) ? subtitles.file : null,
        })),
      spent: this.spent(id),
    };
  }

  /** Links a file into a flight; one on another disk is copied by the next job. */
  bring(id: string, take: string, from: string, to: string): void {
    const dir = this.folder(id);
    mkdirSync(resolve(dir, to, '..'), { recursive: true });
    try {
      linkSync(from, join(dir, to));
    } catch (e) {
      // Taken already: never write there, it may be the user's own file.
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw e;
      writeWhole(
        join(dir, 'studio', 'copies.json'),
        JSON.stringify([...this.copies(dir).filter((c) => c.to !== to), { take, from, to }]),
      );
    }
  }
  /** What is still to copy from another disk. */
  copies(dir: string): Copy[] {
    return (readJson(join(dir, 'studio', 'copies.json')) as Copy[] | null) ?? [];
  }
  /** Copies footage that is on another disk. Part of a job, so never during a recording. */
  async bringIn(id: string, step: Step): Promise<void> {
    const dir = this.folder(id);
    // Read again each time: more may be asked for while a long copy runs.
    for (;;) {
      const next = this.copies(dir).find((c) => !existsSync(join(dir, c.to)));
      if (!next) break;
      const { from, to } = next;
      const target = join(dir, to);
      const total = Math.max(1, bytes(from));
      const part = `${target}.part`;
      const count = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          seen += chunk.length;
          step.say('Copying the footage from its disk', seen / total);
          done(null, chunk);
        },
      });
      let seen = 0;
      await pipeline(createReadStream(from), count, createWriteStream(part), {
        signal: step.signal,
      });
      renameSync(part, target);
    }
    rmSync(join(dir, 'studio', 'copies.json'), { force: true });
  }

  // Bringing footage in ---------------------------------------------------------------------------
  /** Looks at a file or folder and says what could be opened from it. Reads only. */
  inspect(path: string): Found {
    const full = resolve(unquoted(path));
    if (!path.trim() || !existsSync(full)) throw new Refused(404, 'There is nothing at that path.');
    // "2026-12-22-hudson-at-blue-hour" reads "Hudson at blue hour".
    const bare = basename(full).replace(/\.\w{2,4}$/, '');
    const words = bare.replace(/^\d{4}-\d\d-\d\d-(?=.)/, '');
    const title =
      words === bare ? bare : words.charAt(0).toUpperCase() + words.slice(1).replaceAll('-', ' ');
    if (statSync(full).isFile()) {
      if (!VIDEO.has(extname(full).toLowerCase()))
        throw new Refused(422, 'That file is not a video.');
      return {
        kind: 'video',
        title,
        folder: full,
        takes: [{ name: safe(title), file: full, bytes: bytes(full) }],
        cut: null,
        trouble: '',
        films: [],
      };
    }
    const cut = cutOf(full, title);
    const more = {
      cut: cut && typeof cut !== 'string' ? cutFound(cut.cut, cameraIn(cut)) : null,
      trouble: typeof cut === 'string' ? cut : '',
      films: filmsOf(full),
    };
    const recorded = readLines(join(full, 'marks.jsonl'), markSchema)
      .map((m) => m.step)
      .filter((s) => NAME.test(s) && existsSync(join(full, 'video', s, 'game.mkv')));
    if (recorded.length)
      return {
        kind: 'session',
        title,
        folder: full,
        takes: [...new Set(recorded)].map((s) => ({
          name: s,
          file: join(full, 'video', s, 'game.mkv'),
          bytes: bytes(join(full, 'video', s, 'game.mkv')),
        })),
        ...more,
      };
    const pilot = existsSync(join(full, 'scenario.json'));
    const dir = pilot && existsSync(join(full, 'raw')) ? join(full, 'raw') : full;
    const takes = names(dir)
      .filter((n) => ['.mp4', '.mov', '.webm', '.mkv'].includes(extname(n).toLowerCase()))
      // Sim-Pilot keeps the .mkv it joined into the .mp4 of the same name.
      .filter((n) => extname(n) !== '.mkv' || !existsSync(join(dir, n.replace(/\.mkv$/, '.mp4'))))
      .map((n) => ({
        name: safe(n.slice(0, -extname(n).length)),
        file: join(dir, n),
        bytes: bytes(join(dir, n)),
      }));
    if (takes.length === 0) throw new Refused(422, 'There is no footage in that folder.');
    // "my flight" and "my-flight" are two takes. Windows also takes "A" for "a".
    const used = new Set<string>();
    for (const t of takes) {
      const base = t.name;
      for (let n = 2; used.has(t.name.toLowerCase()); n++) t.name = `${base}-${n}`;
      used.add(t.name.toLowerCase());
    }
    return { kind: pilot ? 'sim-pilot' : 'video', title, folder: full, takes, ...more };
  }

  /**
   * Opens chosen takes as a new flight. The originals are only read: files on the same disk are linked
   * (no room taken), others are copied, and everything the studio makes goes in the new folder.
   */
  open(found: Found, chosen: readonly string[], title: string, withCut = false): string {
    const takes = found.takes.filter((t) => chosen.includes(t.name));
    if (takes.length === 0) throw new Refused(422, 'Choose at least one take.');
    const first = takes[0];
    const id = this.create(
      title || found.title,
      found.folder,
      first ? statSync(first.file).mtimeMs : Date.now(),
    );
    const dir = this.folder(id);
    const bring = (take: string, from: string, to: string) => {
      if (existsSync(from)) this.bring(id, take, from, to);
    };
    const copy = (from: string, to: string) => {
      if (existsSync(from)) {
        mkdirSync(resolve(to, '..'), { recursive: true });
        copyFileSync(from, to);
      }
    };
    const marks: string[] = [];
    for (const t of takes) {
      if (found.kind === 'session') {
        // game-fixed.mkv: the skill's own repaired copy, which it prefers.
        for (const f of ['game.mkv', 'game-fixed.mkv', 'app.mkv', 'game.wav'])
          bring(t.name, join(found.folder, 'video', t.name, f), join('video', t.name, f));
        for (const f of ['log', 'inputs.jsonl', 'shots.jsonl', 'telemetry.jsonl', 'marks.jsonl'])
          copy(join(found.folder, 'logs', `${t.name}.${f}`), join(dir, 'logs', `${t.name}.${f}`));
        const mark = readLines(join(found.folder, 'marks.jsonl'), markSchema).findLast(
          (m) => m.step === t.name,
        );
        if (mark) marks.push(JSON.stringify(mark));
      } else {
        bring(
          t.name,
          t.file,
          join('studio', 'source', `${t.name}${extname(t.file).toLowerCase()}`),
        );
        marks.push(JSON.stringify({ step: t.name, startMs: 0, gameStartMs: 0 }));
        // Sim-Pilot's shots are choices of its pilot, not of the user: good to use, never locked.
        const shots = readLines(
          join(found.folder, 'logs', `${t.name}.shots.jsonl`),
          shotSchema.partial().loose(),
        ).filter((s) => s.t0 !== undefined && s.t1 !== undefined);
        if (shots.length) {
          mkdirSync(join(dir, 'logs'), { recursive: true });
          writeWhole(
            join(dir, 'logs', `${t.name}.shots.jsonl`),
            shots
              .map((s) =>
                JSON.stringify({
                  t0: s.t0,
                  t1: s.t1,
                  keep: 'pick',
                  kind: 'sim-pilot',
                  what: typeof s['name'] === 'string' ? s['name'] : 'Shot',
                  ended: s['reason'],
                }),
              )
              .join('\n'),
          );
        }
      }
    }
    writeWhole(join(dir, 'marks.jsonl'), `${marks.join('\n')}\n`);
    const cut = withCut ? cutOf(found.folder, this.meta(id).title) : null;
    if (cut && typeof cut !== 'string')
      try {
        const takes = found.takes.map((t) => t.name);
        bringCut(this, id, cut, takes, null);
      } catch (e) {
        // The footage is open all the same, and the flight's page still offers the cut.
        console.error('The cut could not be brought in', e);
      }
    return id;
  }
}

const safe = (n: string): string =>
  n
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 80) || 'take';
