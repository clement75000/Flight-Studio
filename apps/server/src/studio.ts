import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  CHART_NAMES,
  placeCharts,
  shownFile,
  stillOf,
  answerSchema,
  changesFilm,
  changesIn,
  changesShorts,
  describeShortChange,
  toFrame,
  shownOf,
  describeSound,
  checkCut,
  clipSchema,
  critiqueSchema,
  applyOp,
  describeOp,
  edlSchema,
  findingSchema,
  asFilmed,
  forEngine,
  hasScreen,
  shotsOf,
  shotRangeSchema,
  shotTrouble,
  MOST_SHOTS,
  effectIdeasSchema,
  layout,
  placingSchema,
  scoreSchema,
  withPlaced,
  type Placing,
  highlightLength,
  HIGHLIGHT,
  filmSeconds,
  framesSchema,
  shortIdeasSchema,
  shortEnd,
  shortProblems,
  shortSeconds,
  type Looking,
  type Op,
  type Short,
  type ShortChange,
  type ShortOp,
  musicBriefSchema,
  scriptSchema,
  MUSIC_STYLES,
  mayPropose,
  movesFor,
  nameChapters,
  newChoices,
  PHASES,
  proposalSchema,
  readCopy,
  shotPlanSchema,
  styleOfferSchema,
  transcript,
  withIds,
  type ChatKind,
  type Check,
  withEnd,
  type Cut,
  type Format,
  type FlightView,
  type SetupId,
  type TakeInfo,
  kitChoicesSchema,
  type Kit,
  type KitChoices,
  type Move,
  type NextPlan,
  cameraOf,
  type Proposal,
  type Route,
  type ShotRange,
} from '@flight-studio/core';
import {
  contactSheets,
  filmSheets,
  findCuts,
  findSpeech,
  makePreviews,
  makeSegment,
  measure,
  planCut,
  renderCut,
  run,
  script,
  scriptEnv,
  type Step,
} from '@flight-studio/media';
import { brought, cameAlong, giveUp, setBrought } from './bring-cut';
import { decider, toolsFor } from './gate';
import { NEXT, type Chats } from './chats';
import { ask, type Session, type Talk } from './claude';
import { Bookends } from './bookends';
import { cameraChanges } from './camera';
import { readJson, writeWhole, type Config } from './config';
import { Covers } from './cover';
import { bytes, readLines, renderedSchema, type Flights } from './flights';
import {
  againPrompt,
  criticPrompt,
  firstCutPrompt,
  openerPrompt,
  flightFacts,
  effectsPrompt,
  placingPrompt,
  scorePrompt,
  framingPrompt,
  highlightPrompt,
  shortsAgainPrompt,
  shortsPrompt,
  musicPrompt,
  narrationPrompt,
  notePrompt,
  publishPrompt,
  canSetUp,
  replyPrompt,
  shotPlanPrompt,
  stylePrompt,
  talkPrompt,
  type Around,
  type Beside,
} from './prompts';
import { Refused, said } from './refused';
import { Charts, type OfficialLinks } from './charts';
import { Effects } from './effects';
import { Narration } from './narration';
import { checkRoom } from './room';
import { Highlight } from './highlight';
import { MadeVideos } from './made';
import { Shorts } from './shorts';
import { Sound } from './sound';
import { putSubtitles, writtenBy } from './subtitles';
import { freeable, removeFiles } from './storage';

const TRIES = 3;
const SHEETS = 8;
const plainClip = clipSchema
  .pick({
    seg: true,
    in: true,
    out: true,
    phase: true,
    title: true,
    sub: true,
    pip: true,
    speed: true,
    why: true,
  })
  .strip()
  .required({ why: true });
const end = z.object({
  seg: z.string().min(1),
  in: z.number().min(0),
  out: z.number().min(0),
  title: z.string().min(1),
  sub: z.string().optional(),
  titleAt: z.enum(['top', 'middle', 'bottom']).optional(),
});
const firstCutSchema = z.object({
  story: z.string(),
  intro: end,
  clips: z.array(plainClip).min(1).max(120),
  outro: end,
});

const shotList = z.array(shotRangeSchema).max(MOST_SHOTS);
const screensSchema = z.object({ opening: shotList, ending: shotList });
type Screens = z.infer<typeof screensSchema>;
/** A cut with the shots of its two screens. One without shots keeps its plain one. */
function withScreens(cut: Cut, { opening, ending }: Screens, route: Route | null): Cut {
  return {
    ...cut,
    intro:
      opening.length && route ? { ...cut.intro, screen: { ...route, shots: opening } } : cut.intro,
    outro: ending.length ? { ...cut.outro, screen: { shots: ending } } : cut.outro,
  };
}

/** What is asked of the critic now: every finding says what would mend it, even if nothing can. */
const criticSchema = critiqueSchema.extend({
  findings: z.array(findingSchema.required({ ops: true })).max(20),
});

/** A cut in words, for the conversation. */
const cutWords = (story: string, clips: z.infer<typeof firstCutSchema>['clips']): string =>
  [story, clips.map((c) => `1. **${c.title || c.phase || 'Clip'}**: ${c.why}`).join('\n')].join(
    '\n\n',
  );

/** A proposal that was rejected whole, and when: its choices are taken back with it. */
const rejectedSchema = z.object({ at: z.number(), proposal: proposalSchema });

const TEXTS = /\.(jsonl?|txt|md|csv|srt|vtt)$/i;
const MOST_TEXTS = 80;
/** The files of a flight that can be read as text, with their sizes. The conversations are left out. */
function textsOf(dir: string): { file: string; kb: number }[] {
  return ['', 'logs', 'studio', 'publish']
    .flatMap((at) => {
      try {
        return readdirSync(join(dir, at), { withFileTypes: true })
          .filter((f) => f.isFile() && TEXTS.test(f.name))
          .map((f) => ({
            file: at ? `${at}/${f.name}` : f.name,
            kb: Math.ceil(statSync(join(dir, at, f.name)).size / 1024),
          }));
      } catch {
        return []; // not every flight has them all
      }
    })
    .slice(0, MOST_TEXTS);
}

/** An answer that may also name missing parts to install. Only what is missing, and only what the app can install. */
function withSetUp<T extends z.ZodRawShape>(answer: z.ZodObject<T>, parts: readonly Check[]) {
  const [first, ...rest] = canSetUp(parts);
  return first ? answer.extend({ setUp: z.array(z.enum([first, ...rest])).default([]) }) : answer;
}
/** What a conversation may answer. It is not asked about a highlight or Shorts that are not there. */
const answerFor = ({ highlight, shorts }: Beside) =>
  highlight && shorts.length
    ? answerSchema
    : highlight
      ? answerSchema.omit({ shorts: true })
      : shorts.length
        ? answerSchema.omit({ highlight: true })
        : answerSchema.omit({ highlight: true, shorts: true });
/** Which changes the user took, by their place in each list of the proposal. */
export interface Taken {
  readonly accepted: readonly number[];
  readonly sounds: readonly number[];
  readonly highlight: readonly number[];
  readonly shorts: readonly number[];
}
function setUpIn(data: unknown, parts: readonly Check[]): SetupId[] {
  const got = z.object({ setUp: z.array(z.string()).default([]) }).safeParse(data);
  return got.success ? canSetUp(parts).filter((id) => got.data.setUp.includes(id)) : [];
}

/** One name for everything that is laid on a film; empty when nothing is. */
const together = (...stamps: string[]) => stamps.filter(Boolean).join('+');

/** The work behind each button, one method per job. */
export class Studio {
  readonly sound: Sound;
  readonly effects: Effects;
  readonly narration: Narration;
  readonly shortFilms: Shorts;
  readonly highlights: Highlight;
  readonly charts: Charts;
  readonly covers: Covers;
  readonly bookends: Bookends;
  private readonly highlightEnds: Bookends;
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    official?: OfficialLinks,
  ) {
    this.charts = new Charts(config, flights, official);
    this.covers = new Covers(config, flights);
    this.bookends = new Bookends(config, flights);
    flights.screensOf = (dir, takes, cut) => this.bookends.stills(dir, { takes }, cut);
    flights.noOpener = () => this.bookends.unable();
    this.sound = new Sound(config, flights);
    this.effects = new Effects(config, flights, this.sound);
    this.narration = new Narration(config, flights);
    const made = new MadeVideos(flights, this.sound);
    this.shortFilms = new Shorts(config, flights, this.sound, made);
    this.highlightEnds = new Bookends(config, flights, 'highlight');
    this.highlights = new Highlight(config, flights, this.sound, made, this.highlightEnds);
    flights.laidOn = (id) =>
      together(this.sound.stamp(id), this.effects.stamp(id), this.narration.stamp(id));
  }

  /** `asked`: the user wants the editing files that were removed back. Otherwise those takes are left alone. */
  async prepare(id: string, step: Step, asked = false): Promise<void> {
    const dir = this.flights.folder(id);
    const t = this.config.tools;
    // What a preparation or a render that was cut short left behind.
    await removeFiles(dir, (await freeable(this.flights, id)).leftovers);
    await checkRoom(this.config, this.flights, id, 'prepare', asked);
    const freed = this.flights.freed(id);
    if (asked && freed) this.flights.setFreed(id, null);
    await this.flights.bringIn(id, step);
    this.flights.softenAuto(id);
    const along = new Set(cameAlong(dir).segments);
    for (const mark of this.flights.marks(id)) {
      const take = mark.step;
      const video = join(dir, 'video', take);
      const source = this.flights.source(dir, take);
      // Came along with a cut as a finished segment: only its previews are made.
      const given = along.has(take);
      if (
        existsSync(join(dir, 'studio', 'takes', `${take}.json`)) ||
        (!asked && freed && Object.hasOwn(freed.takes, take)) ||
        (!given && !source && !existsSync(join(video, 'game.mkv')))
      )
        continue;
      // An editing copy cut short looks like a whole one: only a finished one leaves this mark.
      const whole = join(dir, 'studio', 'takes', `${take}.copied`);
      if (!given && !existsSync(whole)) {
        for (const kind of ['.game.mp4', '.mp4', '.pip.mp4', '.game.mp4.cuts.json'])
          rmSync(join(dir, 'segments', take + kind), { force: true });
        if (source) {
          step.say('Making the editing copy', null);
          await run(process.execPath, [script(t, 'import.mjs'), dir, source, '--name', take], {
            env: scriptEnv(t, false),
            cwd: dir,
            signal: step.signal,
          });
        } else
          await makeSegment(
            t,
            dir,
            take,
            mark.audioStartMs && mark.gameStartMs
              ? (mark.audioStartMs - mark.gameStartMs) / 1000
              : 0,
            step,
          );
        mkdirSync(join(dir, 'studio', 'takes'), { recursive: true });
        writeFileSync(whole, '');
      }
      if (!given && !source && !existsSync(join(dir, 'studio', 'health', `${take}.json`))) {
        step.say('Measuring the recording', null);
        mkdirSync(join(dir, 'studio', 'health'), { recursive: true });
        writeWhole(
          join(dir, 'studio', 'health', `${take}.json`),
          JSON.stringify(await measure(t.skills, t.ffprobe, take, video)),
        );
      }
      let files;
      try {
        files = await makePreviews(t, dir, take, step);
      } catch (e) {
        if (!given || step.signal.aborted) throw e;
        giveUp(this.flights, id, take, e);
        continue;
      }
      await findCuts(t, dir, take, step);
      await run(
        t.ffmpeg,
        [
          '-v',
          'error',
          '-y',
          '-ss',
          String(files.seconds * 0.4),
          '-i',
          join(dir, 'studio', 'takes', `${take}.proxy.mp4`),
          '-frames:v',
          '1',
          '-update',
          '1',
          join(dir, 'studio', 'takes', `${take}.poster.jpg`),
        ],
        { signal: step.signal },
      );
      const model = this.config.speechModel;
      if (model)
        try {
          await findSpeech(t, dir, take, model, step);
        } catch (e) {
          if (step.signal.aborted) throw e;
          writeFileSync(join(dir, 'studio', 'speech.log'), said(e)); // the flight is usable without its transcript
        }
      writeWhole(join(dir, 'studio', 'takes', `${take}.json`), JSON.stringify(files)); // last: it says the take is ready
    }
    // Claude's sheets were removed too: a conversation still looks at them.
    if (asked && freed?.sheets) await this.makeSheets(dir, this.flights.takes(id), step);
    await this.checkBrought(id, step);
  }
  private async makeSheets(dir: string, takes: readonly TakeInfo[], step: Step) {
    const per = Math.max(1, Math.floor(SHEETS / takes.length));
    const sheets = [];
    rmSync(join(dir, 'studio', 'sheets'), { recursive: true, force: true });
    for (const take of takes.slice(0, SHEETS))
      sheets.push({
        seg: take.seg,
        ...(await contactSheets(this.config.tools, dir, take.seg, take.seconds, per, step)),
      });
    return sheets;
  }

  /** Asks the edit engine about a cut that was just brought in, so its verdict is there before a render. */
  private async checkBrought(id: string, step: Step): Promise<void> {
    const dir = this.flights.folder(id);
    const b = brought(dir);
    const v = this.flights.view(id);
    if (b?.engine !== null || !v.cut || b.revision !== v.revision) return;
    if (v.takes.some((t) => !t.ready)) return;
    let engine = '';
    step.say('The edit engine checks the cut', null);
    try {
      await planCut(
        this.config.tools,
        dir,
        this.engineCut(dir, v.cut),
        v.takes.some((t) => t.hasApp),
        step.signal,
      );
    } catch (e) {
      if (step.signal.aborted) throw e;
      engine = said(e).slice(0, 1500);
    }
    setBrought(dir, { engine });
  }
  /** The file the edit engine reads: the cut itself, unless it has a title sequence to explain. */
  private engineCut(dir: string, cut: Cut): string {
    const next = forEngine(cut, (seg) => cameraChanges(dir, seg));
    if (next === cut) return join(dir, 'edl.json');
    const file = join(dir, 'studio', 'engine.json');
    writeWhole(file, JSON.stringify(next, null, 2));
    return file;
  }
  private ready(id: string): { dir: string; v: FlightView; facts: string } {
    const v = this.flights.view(id);
    if (v.freed)
      throw new Refused(
        409,
        'The editing files of this flight were removed. Make them again first.',
      );
    if (v.takes.length === 0 || v.takes.some((t) => !t.ready))
      throw new Refused(409, 'The footage is not ready yet.');
    return {
      dir: v.folder,
      v,
      facts: flightFacts(v, cameraOf(v.takes), this.flights.plan(id)),
    };
  }
  private withCut(id: string) {
    const r = this.ready(id);
    if (!r.v.cut) throw new Refused(409, 'Make a first cut before this.');
    const around: Around = {
      facts: r.facts,
      cut: r.v.cut,
      camera: cameraOf(r.v.takes),
      style: this.config.settings.style,
      brief: r.v.brief,
      format: r.v.format,
      sheets: this.sheets(r.dir),
    };
    return { ...r, cut: r.v.cut, around };
  }

  /** Finds the charts the flight used, and has the route drawn on them. The film is not touched. */
  async findCharts(id: string, step: Step, talk: Talk, search = true): Promise<void> {
    const { dir, v, facts } = this.ready(id);
    await this.charts.find(
      { id, v, step, talk },
      facts,
      async () => {
        const there = this.sheets(dir);
        return there.length
          ? there
          : (await this.makeSheets(dir, v.takes, step)).flatMap((s) => s.files);
      },
      search,
    );
  }

  /** Claude's first cut, checked by the edit engine and sent back until it passes. */
  async firstCut(id: string, wish: string, step: Step, talk: Talk): Promise<void> {
    const { dir, v, facts } = this.ready(id);
    const sheets = await this.makeSheets(dir, v.takes, step);
    const charts = this.charts.kept(id).list.filter((c) => shownFile(c) !== null);
    const screens = this.screensFor(id);
    const text = firstCutPrompt(
      facts,
      sheets,
      wish.slice(0, 2000),
      { style: this.config.settings.style, format: v.format },
      charts.map((c) => c.kind),
      screens,
    );
    const ways = {
      ...{ kind: 'cut' as const, what: 'First cut', best: v.best, wrong: () => '', screens },
      // The studio lays the charts over Claude's clips: where they go follows from the flight.
      finish: (whole: Cut) => {
        const { cut, left } = placeCharts(whole, charts, {
          camera: cameraOf(v.takes),
          best: v.best,
        });
        if (left.length)
          talk.say(
            `There was no room in this cut for: ${charts
              .filter((c) => left.includes(c.id))
              .map((c) => CHART_NAMES[c.kind])
              .join(', ')}.`,
          );
        return cut;
      },
    };
    const { story, cut } = await this.askCut(v, text, ways, step, talk);
    this.flights.saveCut(id, cut, null);
    this.flights.leftByClaude(id, cut);
    this.flights.setMeta(id, { story, held: '', fresh: false });
    rmSync(join(dir, 'studio', 'critique.json'), { force: true });
    // What waits for the highlight and the Shorts is still about them.
    this.keepWaiting(id, (p) => ({ ...p, ops: [], sounds: [] }));
    // The music followed the cut before this one.
    this.sound.dropPlan(id);
    if (this.sound.waiting(id).length && !this.sound.missing())
      try {
        await this.fitMusic(id, '', step, talk);
      } catch (e) {
        // The cut is made. The tracks take turns until the user has them fitted on the Sound page.
        if (step.signal.aborted) throw e;
      }
  }
  /** What a cut can open and close on; null when this PC can't make it. */
  private screensFor(id: string): { route: Route | null } | null {
    return this.bookends.unable()
      ? null
      : { route: this.bookends.route(id, this.charts.kept(id).flown) };
  }
  /** Shots for the opening and the end screen of a cut that is there. The rest of it stays as it is. */
  async opener(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const why = this.bookends.unable();
    if (why) throw new Refused(409, why);
    const { dir, v, around } = this.withCut(id);
    const { route } = this.screensFor(id) ?? { route: null };
    const lengths = Object.fromEntries(v.takes.map((x) => [x.seg, x.seconds]));
    let text = openerPrompt(words.slice(0, 2000), route, around);
    let session: Session | undefined;
    let problems = '';
    for (let n = 1; n <= TRIES; n++) {
      const a = await ask(this.config, dir, {
        ...{ flight: id, kind: 'opener', may: 'look', step, talk, text },
        what: n === 1 ? 'Opening' : 'Opening, corrected',
        schema: screensSchema.extend({ say: z.string() }),
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = screensSchema.extend({ say: z.string() }).safeParse(a.data);
      if (!got.success)
        problems = got.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
      else {
        talk.say(got.data.say);
        // The user may have gone on cutting meanwhile: only the two ends of what is there now change.
        const next = (now: Cut) => withScreens(now, got.data, route);
        const cut = next(this.flights.cut(id) ?? around.cut);
        const only = { ...cut, clips: [] };
        problems = [
          ...(got.data.ending.length ? [] : ['"ending" has no shots']),
          ...(route && !got.data.opening.length ? ['"opening" has no shots'] : []),
          ...checkCut(only, lengths, [])
            .map((p) => p.text)
            .filter((x) => x.includes(', shot ')),
          ...this.shotsWrong(cut, v),
        ].join('\n');
        if (!problems) {
          const { trouble } = await this.drawScreens(v, cut, step, talk);
          if (!trouble || n === TRIES) {
            this.flights.saveCut(
              id,
              next(this.flights.cut(id) ?? around.cut),
              this.flights.revision(id),
            );
            if (!route)
              talk.say(
                'The recording has no take-off and landing at two places, so the film has no map. Its opening stays one shot.',
              );
            return;
          }
          problems = trouble;
        }
      }
      text = againPrompt(problems);
      if (n < TRIES) talk.again(`These shots don’t work:\n${problems.slice(0, 1500)}`);
    }
    throw new Error(
      `Claude chose shots ${TRIES} times, and none of them worked. The last reason:\n${problems.slice(0, 1500)}`,
    );
  }
  /** Shots of the two screens in which the camera changes: the script dissolves only between shots. */
  private shotsWrong(cut: Cut, v: FlightView): string[] {
    const camera = cameraOf(v.takes);
    return [
      ...shotTrouble(shotsOf(cut, 'intro'), camera, 'Opening'),
      ...shotTrouble(shotsOf(cut, 'outro'), camera, 'Ending'),
    ];
  }
  /** Draws the pages again until they show what the cut says: it may be edited meanwhile. */
  async pages(id: string, step: Step): Promise<void> {
    for (let n = 0; n < TRIES; n++) {
      const { v } = this.ready(id);
      if (!v.cut || !this.bookends.old(v, v.cut)) break;
      await this.bookends.draw(v, v.cut, step);
    }
    for (let n = 0; n < TRIES; n++) await this.highlights.pages(id, step);
  }
  /** Makes the pictures of the two pages. Says which shots lag: a render can't mend those, another shot can. */
  private async drawScreens(
    v: FlightView,
    cut: Cut,
    step: Step,
    talk: Talk,
    bookends = this.bookends,
  ): Promise<{ drawn: boolean; trouble: string }> {
    try {
      const { laggy } = await bookends.draw(v, cut, step);
      const trouble = laggy.map(({ of, shot }) => {
        const s: ShotRange | undefined = shotsOf(cut, of === 'opener' ? 'intro' : 'outro')[shot];
        return `${of === 'opener' ? 'Opening' : 'Ending'}, shot ${shot + 1}${s ? ` (${s.seg} ${s.in}-${s.out})` : ''}: the simulator held its picture, so it looks as if it lags. Take another shot, or another part of it.`;
      });
      return { drawn: true, trouble: trouble.join('\n') };
    } catch (e) {
      if (step.signal.aborted) throw e;
      talk.say(`The map and the end screen could not be drawn: ${said(e).slice(0, 500)}`);
      return { drawn: false, trouble: '' };
    }
  }
  /** A short film beside the film, with a cut of its own. It takes the place of the one before. */
  async highlight(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const { v, around } = this.withCut(id);
    const screens = this.screensFor(id);
    const text = highlightPrompt(words.slice(0, 2000), around, screens);
    const ways = {
      ...{ kind: 'highlight' as const, what: 'Highlight', best: [], screens },
      pages: this.highlightEnds,
      drop: v.best.map((b) => b.id),
      // One that is too short may be all the footage gives.
      wrong: (cut: Cut) =>
        filmSeconds(cut, cameraOf(v.takes)) > HIGHLIGHT.most ? highlightLength(cut, v) : '',
    };
    const { story, cut } = await this.askCut(v, text, ways, step, talk);
    this.highlights.put(id, { story, music: true, cut });
    // Its clips have the names of those before them.
    this.keepWaiting(id, (p) => ({ ...p, highlight: [] }));
    await this.sound.ready(v, layout(cut, cameraOf(v.takes)), step);
  }
  renderHighlight(id: string, step: Step): Promise<void> {
    return this.highlights.render(id, (dir, cut) => this.engineCut(dir, cut), step);
  }

  /** Asks for a whole cut, and sends it back until our rules and the edit engine let it pass. */
  private async askCut(
    v: FlightView,
    first: string,
    ways: {
      readonly kind: ChatKind;
      readonly what: string;
      /** Shots that must stay whole. */
      readonly best: FlightView['best'];
      /** Shots that need not. */
      readonly drop?: string[];
      /** What the studio adds to it, before it is checked. */
      readonly finish?: (cut: Cut) => Cut;
      /** What else is wrong with it. */
      readonly wrong: (cut: Cut) => string;
      /** The film opens and closes on screens of its own. */
      readonly screens?: { readonly route: Route | null } | null;
      /** Who draws those. */
      readonly pages?: Bookends;
    },
    step: Step,
    talk: Talk,
  ): Promise<{ story: string; cut: Cut }> {
    const dir = v.folder;
    const lengths = Object.fromEntries(v.takes.map((x) => [x.seg, x.seconds]));
    const file = join(dir, 'studio', 'candidate.json');
    let text = first;
    const schema = ways.screens ? firstCutSchema.extend(screensSchema.shape) : firstCutSchema;
    let session: Session | undefined;
    let problems = '';
    for (let n = 1; n <= TRIES; n++) {
      const a = await ask(this.config, dir, {
        flight: v.id,
        kind: ways.kind,
        what: n === 1 ? ways.what : `${ways.what}, corrected`,
        text,
        may: 'look',
        schema,
        step,
        talk,
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = schema.safeParse(a.data);
      if (!got.success)
        problems = got.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
      else {
        const { story, intro, clips, outro } = got.data;
        const edl = { intro, clips, outro };
        const shots = screensSchema.safeParse(got.data);
        talk.say(cutWords(story, edl.clips));
        const drop = ways.drop ? { dropShots: ways.drop } : {};
        const app = v.takes.some((x) => x.hasApp);
        // A film that shows the app carries its mark; one of a flight alone shows no product.
        const plain = withIds(edlSchema.parse({ logo: app, ...edl, ...drop }));
        const whole =
          ways.screens && shots.success
            ? withScreens(plain, shots.data, ways.screens.route)
            : plain;
        let cut = ways.finish?.(whole) ?? whole;
        problems = [
          ...checkCut(cut, lengths, ways.best).map((p) => `${p.clip ?? ''} ${p.text}`.trim()),
          ...this.shotsWrong(cut, v),
          ways.wrong(cut),
        ]
          .filter(Boolean)
          .join('\n');
        if (!problems) {
          writeWhole(file, JSON.stringify(cut, null, 2));
          step.say('The edit engine checks the cut', null);
          try {
            await planCut(this.config.tools, dir, file, app, step.signal);
          } catch (e) {
            if (step.signal.aborted) throw e;
            problems = said(e);
          } finally {
            rmSync(file, { force: true });
          }
        }
        if (!problems && (hasScreen(cut.intro, 'intro') || hasScreen(cut.outro, 'outro'))) {
          const { drawn, trouble } = await this.drawScreens(v, cut, step, talk, ways.pages);
          // Without them the film has its plain shots: a page that can't be drawn must not cost the cut.
          if (!drawn) cut = { ...cut, intro: plain.intro, outro: plain.outro };
          // Shots that lag are better than no cut.
          if (n < TRIES) problems = trouble;
        }
        if (!problems) return { story, cut };
      }
      text = againPrompt(problems);
      if (n < TRIES) talk.again(`The edit engine refused this cut:\n${problems.slice(0, 1500)}`);
    }
    throw new Error(
      `Claude made ${TRIES} cuts and the edit engine refused each one. The last reason:\n${problems.slice(0, 1500)}`,
    );
  }

  /** The shots Claude would film on the coming flight, for the live director to follow. */
  async planShots(
    words: string,
    format: Format | null,
    moves: readonly Move[],
    step: Step,
    talk: Talk,
  ): Promise<void> {
    const dir = join(this.config.data, NEXT);
    mkdirSync(join(dir, 'studio'), { recursive: true });
    const phases = PHASES.filter((p) => movesFor(moves, p).length > 0);
    const [first, ...rest] = [
      ...new Set(phases.flatMap((p) => movesFor(moves, p).map((m) => m.id))),
    ];
    if (!first)
      throw new Refused(409, 'No camera moves were found. Install Shot Director in the simulator.');
    const answer = z.object({
      say: z.string(),
      beats: z
        .array(z.object({ phase: z.enum(phases), move: z.enum([first, ...rest]), why: z.string() }))
        .min(1)
        .max(40),
    });
    const a = await ask(this.config, dir, {
      flight: 'next',
      kind: 'plan',
      what: 'Shot plan',
      text: shotPlanPrompt(words, phases, moves, format),
      may: 'none',
      bare: true,
      schema: answer,
      step,
      talk,
    });
    const got = answer.safeParse(a.data);
    if (!got.success)
      throw new Error('Claude answered with a plan the studio can’t use. Try again.');
    // A move in a phase where it can't be played would only be waited for in vain.
    const beats = got.data.beats.flatMap((b) => {
      const m = movesFor(moves, b.phase).find((x) => x.id === b.move);
      return m ? [{ ...b, title: m.title }] : [];
    });
    if (!beats.length) throw new Error('None of the planned shots fits its phase. Try again.');
    talk.say(
      [got.data.say, beats.map((b) => `- **${b.phase}: ${b.title}.** ${b.why}`).join('\n')].join(
        '\n\n',
      ),
    );
    writeWhole(
      join(dir, 'studio', 'shotplan.json'),
      JSON.stringify({ say: got.data.say, beats }, null, 2),
    );
  }
  /** That plan, until a recording takes it. */
  nextPlan(): NextPlan | null {
    const dir = join(this.config.data, 'next', 'studio');
    const plan = shotPlanSchema.safeParse(readJson(join(dir, 'shotplan.json')));
    return plan.success
      ? {
          ...plan.data,
          cost: readLines(join(dir, 'spent.jsonl'), z.object({ cost: z.number() })).reduce(
            (n, r) => n + r.cost,
            0,
          ),
        }
      : null;
  }

  /** Returns the missing parts the pilot asked for. */
  async note(
    id: string,
    note: string,
    looking: Looking | null,
    step: Step,
    talk: Talk,
  ): Promise<SetupId[]> {
    const { dir, around } = this.withCut(id);
    const allowed = this.allowed(dir, around.sheets.length > 0, true, talk);
    const { parts } = allowed;
    const beside = this.beside(id, looking);
    const sounds = await this.laid(id, around, step);
    this.flights.addChoices(id, [{ did: 'asked', what: note.slice(0, 1000), why: '' }]);
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'note',
      what: 'Note to the editor',
      text: notePrompt(note.slice(0, 4000), around, allowed, sounds, beside),
      may: 'talk',
      gate: allowed.gate,
      bare: true,
      schema: withSetUp(answerFor(beside), parts),
      step,
      talk,
    });
    await this.propose(id, a.data, step, talk);
    return setUpIn(a.data, parts);
  }
  /** The highlight and the Shorts, as a conversation is told about them. */
  private beside(id: string, looking: Looking | null): Beside {
    return {
      highlight: this.highlights.get(id)?.cut ?? null,
      shorts: this.shortFilms.all(id).list,
      takes: this.shortFilms.takes(this.flights.view(id)),
      looking,
    };
  }
  private laid(id: string, { cut, camera }: Pick<Around, 'cut' | 'camera'>, step: Step) {
    return this.effects.laid(id, layout(cut, camera), step.signal);
  }
  /** What the user lets Claude do in a conversation: its tools, and what it is told about them. */
  private allowed(dir: string, sheets: boolean, flight: boolean, talk: Talk) {
    const { may } = this.config.settings;
    const gate = {
      tools: toolsFor(may, { sheets, flight }),
      decide: decider(dir, may, talk.ask),
    };
    // What Claude may not have installed is the user's to set up, like the rest.
    const parts = this.config
      .checks()
      .map(({ setup, ...c }): Check => (setup && may.install !== 'off' ? { ...c, setup } : c));
    return { may, gate, parts, files: flight && may.flight !== 'off' ? textsOf(dir) : [] };
  }
  /** Changes to the film and those beside it: kept for the user to accept, one by one. Nothing is changed here. */
  private async propose(id: string, data: unknown, step: Step, talk: Talk): Promise<void> {
    const got = answerSchema.safeParse(data);
    if (!got.success)
      throw new Error(
        'Claude proposed something the editor can’t do. Say it another way and try again.',
      );
    talk.say(got.data.say);
    const v = this.flights.view(id);
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    const sounds = await this.effects.proposed(id, got.data.sounds, film, step.signal);
    const shorts = await this.framed(id, v, got.data.shorts, step);
    this.offer(id, { ...got.data, sounds, shorts }, talk);
  }
  /**
   * Shots that would show other footage come with the place of the aircraft in it, so what the user looks at is what
   * they get. Without one a shot shows the whole picture: nothing is cut off by a guess.
   */
  private async framed(
    id: string,
    v: FlightView,
    ops: readonly ShortOp[],
    step: Step,
  ): Promise<ShortChange[]> {
    const { list } = this.shortFilms.all(id);
    const takes = this.shortFilms.takes(v);
    const changes = ops.map((op): ShortChange => ({ op })).filter((c) => changesShorts(list, c));
    const shots = changes.flatMap((change) => {
      const shot = toFrame(list, change);
      const take = takes.find((t) => t.seg === shot?.seg);
      if (!shot) return [];
      change.box = null;
      const seen = shownOf(shot, take?.camera ?? []);
      // There is no picture of footage that is not there.
      return take && shot.out <= take.seconds + 0.05 && seen.out - seen.in >= 1
        ? [{ change, shot }]
        : [];
    });
    if (!shots.length) return changes;
    const one = {
      ...{ id: '0', name: 'New shots', caption: '', tags: [], why: '', music: false },
      ...{ branding: false, clips: shots.map((x) => x.shot) },
    };
    try {
      const [got] = await this.frameShorts(id, v.folder, [one], step);
      shots.forEach(({ change }, i) => {
        change.box = got?.clips[i]?.box ?? null;
      });
    } catch (e) {
      // The answer is there and paid for.
      if (step.signal.aborted) throw e;
    }
    return changes;
  }
  /** An answer without changes leaves what already waits where it is. */
  private offer(id: string, p: Proposal, talk: Talk): void {
    const cut = this.flights.cut(id);
    const best = this.highlights.get(id)?.cut ?? null;
    const does = (c: Cut | null, list: readonly Op[]) => list.filter((o) => c && changesFilm(c, o));
    const { say, sounds, shorts } = p;
    const kept = { say, ops: does(cut, p.ops), sounds, highlight: does(best, p.highlight), shorts };
    if (!changesIn(kept)) return;
    writeWhole(
      join(this.flights.folder(id), 'studio', 'proposal.json'),
      JSON.stringify(kept, null, 2),
    );
    rmSync(join(this.flights.folder(id), 'studio', 'rejected.json'), { force: true });
    talk.offer(changesIn(kept));
  }
  /** Takes out of what waits the changes to something that is not there any more. */
  private keepWaiting(id: string, what: (p: Proposal) => Proposal): void {
    const dir = join(this.flights.folder(id), 'studio');
    const keep = (name: string, p: Proposal, whole: (left: Proposal) => object) => {
      const left = what(p);
      if (changesIn(left)) writeWhole(join(dir, name), JSON.stringify(whole(left), null, 2));
      else rmSync(join(dir, name), { force: true });
    };
    const p = this.flights.proposal(id);
    if (p) keep('proposal.json', p, (left) => left);
    // The same for what was rejected, and can still be brought back.
    const kept = rejectedSchema.safeParse(readJson(join(dir, 'rejected.json')));
    if (kept.success)
      keep('rejected.json', kept.data.proposal, (left) => ({ ...kept.data, proposal: left }));
  }
  /** A Short was deleted. */
  withoutShort(id: string, short: string): void {
    this.keepWaiting(id, (p) => ({ ...p, shorts: p.shorts.filter((c) => c.op.short !== short) }));
  }
  /**
   * What the user took and left of a proposal. The page changes the cut itself, as one step to undo; the sounds, the
   * highlight and the Shorts are changed here. One that is rejected whole is kept until there is another, so it can be brought back.
   */
  decide(id: string, taken: Taken): void {
    const { accepted, sounds, highlight, shorts } = taken;
    const p = this.flights.proposal(id);
    const cut = this.flights.cut(id);
    if (!p || !cut) return;
    this.effects.accept(
      id,
      p.sounds.filter((_, i) => sounds.includes(i)),
    );
    const best = this.highlights.get(id)?.cut;
    const { list } = this.shortFilms.all(id);
    const short = (c: ShortChange) => list.find((s) => s.id === c.op.short)?.name ?? '';
    const at = this.flights.addChoices(
      id,
      [
        ...p.ops.map((o, i) => ({
          yes: accepted.includes(i),
          what: describeOp(cut, o),
          why: o.why,
        })),
        ...p.sounds.map((c, i) => ({
          ...{ yes: sounds.includes(i), what: describeSound(cut, c), why: c.why },
        })),
        ...p.highlight.map((o, i) => ({
          yes: highlight.includes(i),
          what: `In the highlight: ${best ? describeOp(best, o) : ''}`,
          why: o.why,
        })),
        ...p.shorts.map((c, i) => ({
          yes: shorts.includes(i),
          what: `In the Short “${short(c)}”: ${describeShortChange(list, c)}`,
          why: c.op.why,
        })),
      ].map(({ yes, ...c }) => ({ did: yes ? 'accepted' : 'rejected', ...c })),
    );
    this.highlights.accept(
      id,
      p.highlight.filter((_, i) => highlight.includes(i)),
    );
    this.shortFilms.accept(
      id,
      p.shorts.filter((_, i) => shorts.includes(i)),
    );
    // What is accepted is Claude's too, not a change by hand.
    const claude = this.flights.byClaude(id);
    if (claude)
      this.flights.leftByClaude(
        id,
        p.ops.filter((_, i) => accepted.includes(i)).reduce(applyOp, claude),
      );
    const dir = join(this.flights.folder(id), 'studio');
    if (accepted.length + sounds.length + highlight.length + shorts.length)
      rmSync(join(dir, 'rejected.json'), { force: true });
    else writeWhole(join(dir, 'rejected.json'), JSON.stringify({ at, proposal: p }, null, 2));
    rmSync(join(dir, 'proposal.json'), { force: true });
  }
  /** Puts back the proposal that was rejected last, as if it had not been. */
  bringBack(id: string): void {
    const dir = join(this.flights.folder(id), 'studio');
    const kept = rejectedSchema.safeParse(readJson(join(dir, 'rejected.json')));
    if (!kept.success || this.flights.proposal(id))
      throw new Refused(409, 'These changes can’t be brought back any more. Ask Claude again.');
    writeWhole(join(dir, 'proposal.json'), JSON.stringify(kept.data.proposal, null, 2));
    this.flights.takeBackChoices(id, kept.data.at);
    rmSync(join(dir, 'rejected.json'), { force: true });
  }

  /** What this flight says about the user's taste, as a new wording to take or leave. */
  async learnStyle(id: string, step: Step, talk: Talk): Promise<void> {
    const dir = this.flights.folder(id);
    const choices = newChoices(this.flights.choices(id));
    const byHand = this.flights.byHand(id);
    const now = this.flights.cut(id);
    if (!choices.length && !byHand.length)
      throw new Refused(409, 'There is nothing new to learn from here.');
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'style',
      what: 'House style',
      text: stylePrompt(this.config.settings.style, choices, byHand),
      may: 'none',
      schema: styleOfferSchema,
      step,
      talk,
    });
    const got = styleOfferSchema.safeParse(a.data);
    if (!got.success) throw new Error('Claude answered in a form the studio can’t use. Try again.');
    talk.say(got.data.say);
    writeWhole(join(dir, 'studio', 'style.json'), JSON.stringify(got.data, null, 2));
    this.flights.addChoices(id, [{ did: 'learned', what: '', why: '' }]);
    // Learned from once: from here on only what is changed after it counts.
    if (now && this.flights.byClaude(id)) this.flights.leftByClaude(id, now);
  }

  /**
   * Goes on with a conversation, or answers a first question. Whatever started it, Claude gets this flight's
   * contact sheets and what the user allows: never the publish step's commands. Returns the missing parts the pilot asked for.
   */
  async reply(
    id: string,
    chat: string,
    chats: Chats,
    fresh: boolean,
    looking: Looking | null,
    step: Step,
    talk: Talk,
  ): Promise<SetupId[]> {
    const { view, session, home } = chats.kept(id, chat);
    const { kind } = view;
    const words = view.items.findLast((x) => x.t === 'ask')?.text ?? '';
    const dir = chats.home(id);
    const flight = id === NEXT ? null : this.ready(id);
    const cut = flight?.v.cut ?? null;
    const camera = cameraOf(flight?.v.takes ?? []);
    const sheets = flight && home === 'flight' ? this.sheets(dir) : [];
    const on = fresh ? null : session;
    const before =
      view.items.length > 1 ? transcript({ ...view, items: view.items.slice(0, -1) }) : '';
    const where = home === 'next' ? chats.home(NEXT) : dir;
    const allowed = this.allowed(where, sheets.length > 0, home === 'flight', talk);
    const { parts } = allowed;
    const proposes = mayPropose(kind) && cut !== null;
    const beside = proposes
      ? this.beside(id, looking)
      : { highlight: null, shorts: [], takes: [], looking };
    // Words need no form, until there is something to install.
    const schema = proposes
      ? withSetUp(answerFor(beside), parts)
      : canSetUp(parts).length
        ? withSetUp(z.object({ say: z.string() }), parts)
        : null;
    const sounds = proposes ? await this.laid(id, { cut, camera }, step) : [];
    const a = await ask(this.config, where, {
      flight: id,
      // Whatever started it: a reply is a reply.
      kind: 'question',
      what: kind === 'question' && !before ? 'Question' : 'Reply in a chat',
      text: on
        ? replyPrompt(kind, words, cut, camera, allowed, sounds, beside)
        : talkPrompt(kind, words, {
            facts: flight?.facts ?? '',
            cut,
            camera,
            sheets,
            before,
            allowed,
            sounds,
            beside,
            style: this.config.settings.style,
            brief: flight?.v.brief ?? '',
            format: flight?.v.format ?? null,
          }),
      may: 'talk',
      gate: allowed.gate,
      bare: true,
      book: dir,
      step,
      talk,
      ...(schema ? { schema } : {}),
      ...(on ? { session: on } : {}),
    });
    if (!schema) return [];
    if (proposes) {
      const got = answerSchema.safeParse(a.data);
      if (got.success && Object.values(got.data).some((x) => Array.isArray(x) && x.length))
        this.flights.addChoices(id, [{ did: 'asked', what: words.slice(0, 1000), why: '' }]);
      await this.propose(id, a.data, step, talk);
    } else talk.say(z.object({ say: z.string() }).parse(a.data).say);
    return setUpIn(a.data, parts);
  }
  private sheets(dir: string): string[] {
    const sheets = join(dir, 'studio', 'sheets');
    return existsSync(sheets)
      ? readdirSync(sheets)
          .filter((n) => /^[\w.-]+\.jpg$/.test(n) && !n.startsWith('_'))
          .slice(0, SHEETS * 2)
          .map((n) => `studio/sheets/${n}`)
      : [];
  }

  async critic(id: string, step: Step, talk: Talk): Promise<void> {
    const { dir, cut, around } = this.withCut(id);
    const film = await filmSheets(this.config.tools, dir, cut, around.camera, step);
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'critic',
      what: 'Critic',
      text: criticPrompt(around, film),
      may: film.length ? 'look' : 'none',
      schema: criticSchema,
      step,
      talk,
    });
    const said = critiqueSchema.parse(a.data);
    talk.say(
      [
        said.verdict,
        said.findings.map((f) => `- **${f.problem}** (${f.level}) ${f.fix}`).join('\n'),
      ].join('\n\n'),
    );
    writeWhole(join(dir, 'studio', 'critique.json'), JSON.stringify(said, null, 2));
    this.offer(
      id,
      {
        ...{ say: said.verdict, ops: said.findings.flatMap((f) => f.ops) },
        ...{ sounds: [], highlight: [], shorts: [] },
      },
      talk,
    );
  }

  /** Claude's idea of the music for this cut. Nothing is composed or looked for yet. */
  async music(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const { dir, around } = this.withCut(id);
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'music',
      what: 'Music',
      text: musicPrompt(words, around),
      may: 'none',
      schema: musicBriefSchema,
      step,
      talk,
    });
    const got = musicBriefSchema.safeParse(a.data);
    if (!got.success) throw new Error('Claude answered in a form the studio can’t use. Try again.');
    const { say, search, styles } = got.data;
    talk.say(
      [
        say,
        `- **To search for:** ${search.join('; ')}\n- **To compose:** ${styles.map((x) => MUSIC_STYLES[x]).join('; ')}`,
      ].join('\n\n'),
    );
    this.sound.keepBrief(id, got.data);
    // Tracks that were added meanwhile.
    if (this.sound.waiting(id).length) await this.fitMusic(id, '', step, talk);
  }
  /**
   * Fits several tracks to the cut: Claude chooses which one carries which part of the story, and where in it that
   * begins. The music skill cuts them to those lengths at the render.
   */
  async fitMusic(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    let said = words.slice(0, 2000);
    do {
      const { dir, around } = this.withCut(id);
      const tracks = await this.sound.hear(id, step);
      if (tracks.length < 2)
        throw new Refused(409, 'One piece of music is fitted to the whole film. Add another one.');
      const a = await ask(this.config, dir, {
        ...{ flight: id, kind: 'music', may: 'none', step, talk },
        what: 'Fitting music',
        text: scorePrompt(said, tracks, this.sound.musicPlan(id), around),
        schema: scoreSchema,
      });
      const got = scoreSchema.safeParse(a.data);
      if (!got.success)
        throw new Error('Claude answered in a form the studio can’t use. Try again.');
      this.sound.keepPlan(id, got.data, new Map(tracks.map((t) => [t.track.id, t.heard])));
      talk.say(got.data.say);
      said = '';
      // Another one was added while Claude was thinking.
    } while (this.sound.waiting(id).length);
  }

  /** Claude's ideas for Shorts, then where the aircraft is in each of their shots. Nothing is rendered. */
  async shorts(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const { dir, v, around } = this.withCut(id);
    const { list } = this.shortFilms.all(id);
    if (list.length > 27)
      throw new Refused(409, 'There are 30 Shorts already. Take some out before you ask for more.');
    const takes = this.shortFilms.takes(v);
    const apps = takes.filter((t) => t.app).map((t) => t.seg);
    const names = list.map((s) => s.name);
    let text = shortsPrompt(words, names, apps, around);
    let session: Session | undefined;
    let got: Omit<Short, 'id'>[] = [];
    let wrong = '';
    for (let n = 1; n <= TRIES; n++) {
      const a = await ask(this.config, dir, {
        flight: id,
        kind: 'shorts',
        what: 'Shorts',
        text,
        may: around.sheets.length ? 'look' : 'none',
        schema: shortIdeasSchema,
        step,
        talk,
        ...(session ? { session } : {}),
      });
      session = a.session;
      const answer = shortIdeasSchema.safeParse(a.data);
      let stopped = !answer.success;
      if (answer.success) {
        const ideas = answer.data.shorts.map((s) => ({
          ...s,
          music: true,
          branding: this.shortFilms.unable() === '',
          clips: s.clips.map((c) => ({ ...c, id: '', box: null })),
        }));
        talk.say(
          [answer.data.say, ideas.map((s) => `- **${s.name}:** ${s.why}`).join('\n')].join('\n\n'),
        );
        const problems = ideas.map((s) => ({
          s,
          list: shortProblems(
            { ...s, id: '0' },
            takes,
            shortSeconds(withEnd({ ...s, id: '0' }, shortEnd(s, takes, around.cut)), takes),
          ),
        }));
        stopped = problems.some((p) => p.list.some((x) => x.stops));
        // What can be made is kept, even if a caption is still too long after the last try.
        got = problems.filter((p) => !p.list.some((x) => x.stops)).map((p) => p.s);
        wrong = problems
          .flatMap((p) =>
            p.list.map(
              (x) => `${p.s.name}${x.clip === null ? '' : `, shot ${x.clip + 1}`}: ${x.text}`,
            ),
          )
          .join('\n');
        if (!wrong) break;
      } else wrong = answer.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
      if (n === TRIES || (n > 1 && !stopped)) break;
      text = shortsAgainPrompt(wrong);
      talk.again(`These Shorts break a rule:\n${wrong.slice(0, 1500)}`);
    }
    if (!got.length)
      throw new Error(`Claude’s Shorts can’t be made. The last reason:\n${wrong.slice(0, 1500)}`);
    // They are there even if framing fails or is stopped: then a shot shows the whole picture.
    let ready = got.map((s, i) => ({ ...s, id: String(i + 1) }));
    try {
      ready = await this.frameShorts(id, dir, ready, step);
    } finally {
      this.shortFilms.bring(id, ready);
    }
  }
  /** Puts in where the aircraft is. A shot without a place shows the whole picture: nothing is cut off. */
  private async frameShorts(
    id: string,
    dir: string,
    shorts: Short[],
    step: Step,
  ): Promise<Short[]> {
    const sheets = new Map<string, { short: Short; clip: number }>();
    try {
      for (const short of shorts) {
        step.say('Making pictures to frame the aircraft', null);
        for (const [clip, file] of await this.shortFilms.sheets(id, short, step))
          sheets.set(file, { short, clip });
      }
      if (!sheets.size) return shorts;
      const a = await ask(this.config, dir, {
        flight: id,
        kind: 'shorts',
        what: 'Shorts, framing',
        text: framingPrompt([...sheets.keys()]),
        may: 'look',
        schema: framesSchema,
        step,
      });
      const got = framesSchema.safeParse(a.data);
      if (!got.success) throw new Error('Claude did not say where the aircraft is.');
      const boxes = new Map(got.data.clips.map((c) => [c.picture, c.box]));
      const framed = shorts.map((s) => ({ ...s, clips: s.clips.map((c) => ({ ...c })) }));
      for (const [file, { short, clip }] of sheets) {
        const box = boxes.get(file);
        const c = framed[shorts.indexOf(short)]?.clips[clip];
        if (c && box && box.right > box.left && box.bottom > box.top) c.box = box;
      }
      return framed;
    } finally {
      for (const f of sheets.keys()) rmSync(join(dir, f), { force: true });
    }
  }

  /** Claude says which sounds would help the film, and what to look for. */
  async ideas(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const { dir, around } = this.withCut(id);
    const has = this.effects.chosen(id).list.filter((e) => e.file !== null);
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'effects',
      what: 'Sound effects',
      text: effectsPrompt(words, has, around),
      may: 'none',
      schema: effectIdeasSchema,
      step,
      talk,
    });
    const got = effectIdeasSchema.safeParse(a.data);
    if (!got.success) throw new Error('Claude answered in a form the studio can’t use. Try again.');
    const { say, effects } = got.data;
    this.effects.bring(id, effects);
    talk.say(
      [say, effects.map((e) => `- **${e.name}:** ${e.search.join('; ')}`).join('\n')]
        .filter(Boolean)
        .join('\n\n'),
    );
    // Sounds that were added meanwhile.
    if (this.effects.unplaced(id).length) await this.place(id, '', false, step, talk);
  }
  /**
   * Lays the user's sounds on the cut: Claude chooses where, and which piece of each, and the music skill cuts, repeats
   * and mixes them at the render. `again` for all of them, else for those that have no place yet.
   */
  async place(id: string, words: string, again: boolean, step: Step, talk: Talk): Promise<void> {
    let files = again ? this.effects.all(id) : this.effects.unplaced(id);
    if (!files.length)
      throw new Refused(409, 'There is no sound to place. Add one, and say where it is from.');
    let said = words.slice(0, 2000);
    while (files.length) {
      const { dir, cut, around } = this.withCut(id);
      step.say('Measuring the sounds', null);
      const heard = await this.effects.hear(id, files, step.signal);
      const known = files.flatMap((f) => {
        const h = heard.get(f.name);
        return h?.heard.length ? [{ name: f.name, ...h }] : [];
      });
      let sounds: Placing[] = [];
      if (known.length) {
        const a = await ask(this.config, dir, {
          ...{ flight: id, kind: 'effects', may: 'none', step, talk },
          what: 'Placing sounds',
          text: placingPrompt(said, known, this.effects.chosen(id), around),
          schema: placingSchema,
        });
        const got = placingSchema.safeParse(a.data);
        if (!got.success)
          throw new Error('Claude answered in a form the studio can’t use. Try again.');
        sounds = got.data.sounds;
        talk.say(got.data.say);
      }
      const film = layout(cut, around.camera);
      const names = files.map((f) => f.name);
      this.effects.save(id, withPlaced(this.effects.chosen(id), names, sounds, film, heard));
      // Another one was added while Claude was thinking.
      files = this.effects.unplaced(id).filter((f) => !names.includes(f.name));
      said = '';
    }
  }

  /** Claude writes what a voice says over the film. Nobody speaks it yet. */
  async narrate(id: string, words: string, step: Step, talk: Talk): Promise<void> {
    const { dir, around } = this.withCut(id);
    const before = this.narration.script(id).lines;
    const a = await ask(this.config, dir, {
      flight: id,
      kind: 'narrate',
      what: 'Narration',
      text: narrationPrompt(words, before, around),
      may: 'none',
      schema: scriptSchema,
      step,
      talk,
    });
    const got = scriptSchema.safeParse(a.data);
    if (!got.success) throw new Error('Claude answered in a form the studio can’t use. Try again.');
    this.narration.bring(id, got.data.lines);
    talk.say([got.data.say, ...got.data.lines.map((l) => `> ${l.text}`)].join('\n\n'));
  }

  /**
   * The picture first, then the sound that is laid on it. The picture is kept beside a film with music
   * or a voice, so another track costs a mix, and none costs nothing. A render takes minutes and the user may
   * choose again meanwhile: music, effects and narration are the ones it started with.
   */
  async render(id: string, step: Step): Promise<void> {
    const { dir, v, cut } = this.withCut(id);
    const { revision } = v;
    const laid = this.sound.plan(id);
    const effects = this.effects.plan(v);
    const script = this.narration.script(id);
    const sound = together(laid?.stamp ?? '', effects.stamp, this.narration.stamp(id, script));
    this.narration.check(v, script);
    await this.effects.check(effects.cues);
    const studio = (name: string) => join(dir, 'studio', name);
    const final = join(dir, 'final.mp4');
    const picture = studio('picture.mp4');
    const pictured = z.object({ revision: z.string() });
    await checkRoom(this.config, this.flights, id, 'render');
    const last = renderedSchema.safeParse(readJson(studio('rendered.json')));
    // The film as it was rendered has this very picture, and no music yet.
    if (
      sound &&
      last.success &&
      last.data.revision === revision &&
      !last.data.sound &&
      last.data.bytes > 0 &&
      bytes(final) === last.data.bytes
    ) {
      rmSync(picture, { force: true });
      linkSync(final, picture);
      writeWhole(studio('picture.json'), JSON.stringify({ revision }));
      rmSync(studio('chapters.txt'), { force: true });
    }
    const kept = pictured.safeParse(readJson(studio('picture.json')));
    let made = picture;
    if (!existsSync(picture) || !kept.success || kept.data.revision !== revision) {
      made = studio('render.mp4');
      try {
        const ends = await this.bookends.build(v, cut, step);
        step.say('The edit engine checks the cut', null);
        await renderCut(
          this.config.tools,
          dir,
          this.engineCut(dir, asFilmed(cut, ends)),
          made,
          cut.clips.length + 2,
          v.takes.some((t) => t.hasApp),
          step,
        );
      } finally {
        this.bookends.clear(dir);
      }
      const chapters = studio('render.chapters.txt');
      writeWhole(studio('chapters.txt'), nameChapters(readFileSync(chapters, 'utf8'), cut));
      rmSync(chapters, { force: true });
      if (sound) {
        rmSync(studio('picture.json'), { force: true });
        renameSync(made, picture);
        writeWhole(studio('picture.json'), JSON.stringify({ revision }));
        made = picture;
      }
    }
    let subtitles = '';
    let heard: { credit: string; musicEnds: number | null } = { credit: '', musicEnds: null };
    if (sound) {
      const { cues, credits } = effects;
      if (laid || cues.length) {
        made = studio('mix.mp4');
        heard = await this.sound.finish(v, laid, picture, made, cues, step);
        heard.credit = [heard.credit, ...credits].filter(Boolean).join('\n');
      }
      ({ film: made, subtitles } = await this.narration.finish(v, script, made, step));
      // Nothing of it is in this cut: the film is the picture, which stays.
      if (made === picture) {
        made = studio('mix.mp4');
        rmSync(made, { force: true });
        linkSync(picture, made);
      }
    }
    try {
      renameSync(made, final);
    } catch {
      throw new Error(
        'The film is rendered, but final.mp4 is open in another program. Close it and render again.',
      );
    }
    for (const f of ['mix.mp4', 'mix-voice.mp4', 'mix-words.mp4'])
      rmSync(studio(f), { force: true });
    const written = last.success ? writtenBy(dir, last.data.subtitles) : null;
    const beside = putSubtitles(dir, written, subtitles);
    if (!sound) for (const f of ['picture.mp4', 'picture.json']) rmSync(studio(f), { force: true });
    if (existsSync(studio('chapters.txt')))
      renameSync(studio('chapters.txt'), join(dir, 'final.chapters.txt'));
    writeWhole(
      studio('rendered.json'),
      JSON.stringify({ revision, sound, ...heard, subtitles: beside, bytes: bytes(final) }),
    );
  }

  async publish(id: string, step: Step, talk: Talk): Promise<void> {
    const v = this.flights.view(id);
    if (!v.films.length) throw new Refused(409, 'Render the film first.');
    const slug =
      v.title
        .normalize('NFKD')
        .replace(/[^\w]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 50) || 'flight';
    await ask(this.config, v.folder, {
      flight: id,
      kind: 'publish',
      what: 'Publish kit',
      text: publishPrompt(
        v,
        slug,
        v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
        this.credit(v.id),
        this.charts.sources(
          v.id,
          (v.cut?.clips ?? []).flatMap((c) => stillOf(c)?.file.replaceAll('\\', '/') ?? []),
        ),
      ),
      may: 'publish',
      product: v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
      step,
      talk,
    });
    if (!this.kit(id).pieces.length)
      throw new Error('Claude ended without writing the texts. Try again.');
  }

  /** The credit that the music in the rendered film asks for. */
  private credit(id: string): string {
    const file = join(this.flights.folder(id), 'studio', 'rendered.json');
    const r = renderedSchema.safeParse(readJson(file));
    return r.success ? r.data.credit : '';
  }

  /** What the user chose for posting. `publish/` stays as Claude made it. */
  settleKit(id: string, choices: KitChoices): void {
    writeWhole(this.choicesFile(id), JSON.stringify(choices, null, 2));
  }
  private choicesFile = (id: string) => join(this.flights.folder(id), 'studio', 'kit.json');

  kit(id: string): Kit {
    const dir = join(this.flights.folder(id), 'publish');
    const read = (n: string) => readFileSync(join(dir, n), 'utf8');
    // The long film first: it is what the pictures and the film belong to.
    const long = (n: string) => Number(!n.startsWith('youtube-'));
    const files = (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')) : []).sort(
      (a, b) => long(a) - long(b) || a.localeCompare(b),
    );
    const pictures = existsSync(join(dir, 'miniatures'))
      ? readdirSync(join(dir, 'miniatures'))
          .filter((n) => /\.(jpe?g|png)$/i.test(n))
          .sort()
      : [];
    const kept = kitChoicesSchema.safeParse(readJson(this.choicesFile(id)) ?? {});
    const there = (f: string | null) => (f && existsSync(join(dir, f)) ? f : null);
    const pieces = files
      .filter((n) => n !== 'README.md')
      .map((n) => readCopy(n, read(n)))
      .map((p, i) => ({
        ...p,
        // Every miniature is shown, named in the text or not.
        pictures: i === 0 ? pictures.map((n) => `miniatures/${n}`) : p.pictures.filter(there),
        pick: there(p.pick),
        video: there(p.video),
      }));
    // The kit has its own copy of the film it was made for. A film with music mixed in has another
    // size than final.mp4, so only a later render leaves the kit behind.
    const film = join(this.flights.folder(id), 'final.mp4');
    const copy = pieces[0]?.video;
    const credit = this.credit(id);
    const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
    const credited =
      !credit ||
      !files[0] ||
      files[0] === 'README.md' ||
      credit.split('\n').every((line) => flat(read(files[0] ?? '')).includes(flat(line)));
    // A film without music can be a picture that was made earlier: then the time of the render counts.
    const rendered = join(this.flights.folder(id), 'studio', 'rendered.json');
    const outdated = (own: string) => {
      const [now, then] = [statSync(film), statSync(own)];
      const at = Math.max(now.mtimeMs, existsSync(rendered) ? statSync(rendered).mtimeMs : 0);
      return now.size !== then.size && at >= then.mtimeMs;
    };
    return {
      pieces,
      stale: Boolean(copy && existsSync(film) && outdated(join(dir, copy))),
      choices: kept.success ? kept.data : kitChoicesSchema.parse({}),
      index: files.includes('README.md') ? read('README.md') : '',
      problems: credited
        ? ''
        : `Its music and sounds must be credited. Add this to the description: ${credit}`,
    };
  }
}
