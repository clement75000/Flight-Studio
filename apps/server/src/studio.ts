import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  checkCut,
  clipSchema,
  critiqueSchema,
  edlSchema,
  forEngine,
  ideasAnswerSchema,
  mayPropose,
  movesFor,
  nameChapters,
  PHASES,
  planOfferSchema,
  proposalSchema,
  readCopy,
  shotPlanSchema,
  transcript,
  withIds,
  type Cut,
  type FlightView,
  type IdeaStep,
  type Phase,
  type PlanOffer,
  type TakeInfo,
  type Kit,
  type Move,
  type NextPlan,
} from '@flight-studio/core';
import {
  contactSheets,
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
import { NEXT, type Chats } from './chats';
import { ask, type Session, type Talk } from './claude';
import { readJson, writeWhole, type Config } from './config';
import { readLines, type Flights } from './flights';
import {
  againPrompt,
  criticPrompt,
  firstCutPrompt,
  flightFacts,
  ideasPrompt,
  notePrompt,
  publishPrompt,
  replyPrompt,
  shotPlanPrompt,
  talkPrompt,
} from './prompts';
import { Refused, said } from './refused';
import { checkRoom } from './room';
import { freeable, removeFiles } from './storage';

const TRIES = 3;
const SHEETS = 8;
/** Three plans to choose from, made only of moves and phases there are. */
const planAnswer = (phases: readonly Phase[], moves: readonly string[]) =>
  z.object({
    plans: z
      .array(
        z.object({
          title: z.string().min(1),
          say: z.string(),
          beats: z
            .array(z.object({ phase: z.enum(phases), move: z.enum(moves), why: z.string() }))
            .min(1)
            .max(40),
        }),
      )
      .min(3)
      .max(4),
  });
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

/** A cut in words, for the conversation. */
const cutWords = (story: string, clips: z.infer<typeof firstCutSchema>['clips']): string =>
  [story, clips.map((c) => `1. **${c.title || c.phase || 'Clip'}**: ${c.why}`).join('\n')].join(
    '\n\n',
  );

/** The work behind each button, one method per job. */
export class Studio {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}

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
    const next = forEngine(cut, (seg) => this.changesIn(dir, seg));
    if (next === cut) return join(dir, 'edl.json');
    const file = join(dir, 'studio', 'engine.json');
    writeWhole(file, JSON.stringify(next, null, 2));
    return file;
  }
  private changesIn(dir: string, seg: string): number[] {
    const r = z
      .object({ cuts: z.array(z.number()) })
      .safeParse(readJson(join(dir, 'segments', `${seg}.game.mp4.cuts.json`)));
    return r.success ? r.data.cuts : [];
  }

  private cameraCuts(dir: string, v: FlightView): Record<string, number[]> {
    return Object.fromEntries(v.takes.map((t) => [t.seg, this.changesIn(dir, t.seg)]));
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
    return { dir: v.folder, v, facts: flightFacts(v, this.cameraCuts(v.folder, v)) };
  }
  private withCut(id: string) {
    const r = this.ready(id);
    if (!r.v.cut) throw new Refused(409, 'Make a first cut before this.');
    return { ...r, cut: r.v.cut };
  }

  /** Claude's first cut, checked by the edit engine and sent back until it passes. */
  async firstCut(id: string, wish: string, step: Step, talk: Talk): Promise<void> {
    const { dir, v, facts } = this.ready(id);
    const t = this.config.tools;
    const sheets = await this.makeSheets(dir, v.takes, step);
    const lengths = Object.fromEntries(v.takes.map((x) => [x.seg, x.seconds]));
    let text = firstCutPrompt(facts, sheets, wish.slice(0, 4000));
    let session: Session | undefined;
    let problems = '';
    for (let n = 1; n <= TRIES; n++) {
      const a = await ask(this.config, dir, {
        flight: id,
        what: n === 1 ? 'First cut' : 'First cut, corrected',
        text,
        may: 'look',
        schema: firstCutSchema,
        step,
        talk,
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = firstCutSchema.safeParse(a.data);
      if (!got.success)
        problems = got.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
      else {
        const { story, ...edl } = got.data;
        talk.say(cutWords(story, edl.clips));
        const cut = withIds(edlSchema.parse({ logo: false, ...edl }));
        problems = checkCut(cut, lengths, v.best)
          .map((p) => `${p.clip ?? ''} ${p.text}`.trim())
          .join('\n');
        if (!problems) {
          const file = join(dir, 'studio', 'candidate.json');
          writeWhole(file, JSON.stringify(cut, null, 2));
          step.say('The edit engine checks the cut', null);
          try {
            await planCut(
              t,
              dir,
              file,
              v.takes.some((x) => x.hasApp),
              step.signal,
            );
          } catch (e) {
            if (step.signal.aborted) throw e;
            problems = said(e);
          }
        }
        if (!problems) {
          this.flights.saveCut(id, cut, null);
          this.flights.setMeta(id, { story });
          for (const f of ['proposal.json', 'critique.json', 'candidate.json'])
            rmSync(join(dir, 'studio', f), { force: true });
          // The other films stay on offer: starting over with one of them is one press.
          this.flights.setIdeas(id, { change: [], publish: [] });
          return;
        }
      }
      text = againPrompt(problems);
      if (n < TRIES) talk.again(`The edit engine refused this cut:\n${problems.slice(0, 1500)}`);
    }
    throw new Error(
      `Claude made ${TRIES} cuts and the edit engine refused each one. The last reason:\n${problems.slice(0, 1500)}`,
    );
  }

  /** Ideas for a step, to choose from. Nothing is made until the user picks one, or brings their own. */
  async ideas(id: string, of: IdeaStep, words: string, step: Step, talk: Talk): Promise<void> {
    const { dir, v, facts } = of === 'story' ? this.ready(id) : this.withCut(id);
    // The log says enough. Footage without flight data has only its pictures.
    const blind = of === 'story' && !v.moments.some((m) => m.kind === 'flight');
    const sheets = blind ? await this.makeSheets(dir, v.takes, step) : [];
    step.say('Claude is looking for ideas', null);
    const a = await ask(this.config, dir, {
      flight: id,
      what: 'Ideas',
      text: ideasPrompt(of, {
        facts,
        cut: of === 'story' ? null : v.cut,
        story: v.story,
        sheets: sheets.flatMap((s) => s.files),
        words,
        before: v.ideas[of] ?? [],
      }),
      may: sheets.length ? 'look' : 'none',
      schema: ideasAnswerSchema,
      step,
      talk,
    });
    const got = ideasAnswerSchema.safeParse(a.data);
    if (!got.success) throw new Error('Claude answered without three ideas. Ask again.');
    const { ideas } = got.data;
    talk.say(ideas.map((i) => `1. **${i.title}.** ${i.pitch}`).join('\n'));
    this.flights.setIdeas(id, { [of]: ideas });
  }

  /** Plans for the shots of the coming flight. The live director follows the one that is chosen. */
  async planShots(words: string, moves: readonly Move[], step: Step, talk: Talk): Promise<void> {
    const dir = join(this.config.data, NEXT);
    mkdirSync(join(dir, 'studio'), { recursive: true });
    const phases = PHASES.filter((p) => movesFor(moves, p).length > 0);
    const [first, ...rest] = [
      ...new Set(phases.flatMap((p) => movesFor(moves, p).map((m) => m.id))),
    ];
    if (!first)
      throw new Refused(409, 'No camera moves were found. Install Shot Director in the simulator.');
    const answer = planAnswer(phases, [first, ...rest]);
    const a = await ask(this.config, dir, {
      flight: 'next',
      what: 'Shot plan',
      text: shotPlanPrompt(words, phases, moves),
      may: 'none',
      schema: answer,
      step,
      talk,
    });
    const got = answer.safeParse(a.data);
    if (!got.success)
      throw new Error('Claude answered with plans the studio can’t use. Try again.');
    // A move in a phase where it can't be played would only be waited for in vain.
    const plans: PlanOffer[] = got.data.plans
      .map((p) => ({
        ...p,
        beats: p.beats.flatMap((b) => {
          const m = movesFor(moves, b.phase).find((x) => x.id === b.move);
          return m ? [{ ...b, title: m.title }] : [];
        }),
      }))
      .filter((p) => p.beats.length);
    if (!plans.length) throw new Error('None of the planned shots fits its phase. Try again.');
    talk.say(
      plans
        .map((p) =>
          [
            `### ${p.title}`,
            p.say,
            p.beats.map((b) => `- **${b.phase}: ${b.title}.** ${b.why}`).join('\n'),
          ].join('\n\n'),
        )
        .join('\n\n'),
    );
    writeWhole(join(dir, 'studio', 'plans.json'), JSON.stringify(plans, null, 2));
    rmSync(join(dir, 'studio', 'shotplan.json'), { force: true });
  }
  /** The plans to choose from, until a recording starts. */
  plans(): PlanOffer[] {
    const r = z
      .array(planOfferSchema)
      .safeParse(readJson(join(this.config.data, NEXT, 'studio', 'plans.json')));
    return r.success ? r.data : [];
  }
  /** The live director will follow this one; null is none of them. */
  choosePlan(n: number | null): void {
    const file = join(this.config.data, NEXT, 'studio', 'shotplan.json');
    if (n === null) {
      rmSync(file, { force: true });
      return;
    }
    const plan = this.plans()[n];
    if (!plan) throw new Refused(404, 'That plan is no longer there. Look at the new ones.');
    writeWhole(file, JSON.stringify(shotPlanSchema.parse(plan), null, 2));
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

  async note(id: string, note: string, step: Step, talk: Talk): Promise<void> {
    const { dir, facts, cut } = this.withCut(id);
    const a = await ask(this.config, dir, {
      flight: id,
      what: 'Note to the editor',
      text: notePrompt(facts, cut, note.slice(0, 4000)),
      may: 'none',
      schema: proposalSchema,
      step,
      talk,
    });
    this.propose(dir, a.data, talk);
  }
  /** Changes to the film: kept for the user to accept, one by one. Nothing is changed here. */
  private propose(dir: string, data: unknown, talk: Talk): void {
    const got = proposalSchema.safeParse(data);
    if (!got.success)
      throw new Error(
        'Claude proposed something the editor can’t do. Say it another way and try again.',
      );
    const { say } = got.data;
    const ways = got.data.ways.filter((w) => w.ops.length);
    talk.say(
      [say, ways.map((w) => `1. **${w.title}.** ${w.gives}`).join('\n')]
        .filter(Boolean)
        .join('\n\n'),
    );
    writeWhole(join(dir, 'studio', 'proposal.json'), JSON.stringify({ say, ways }, null, 2));
    if (ways.length) talk.offer(ways[0]?.ops.length ?? 0, ways.length);
  }

  /**
   * Goes on with a conversation, or answers a first question. Whatever started it, Claude gets words only,
   * or this flight's contact sheets: never the publish step's commands.
   */
  async reply(id: string, chat: string, chats: Chats, fresh: boolean, step: Step, talk: Talk) {
    const { view, session, home } = chats.kept(id, chat);
    const { kind } = view;
    const words = view.items.findLast((x) => x.t === 'ask')?.text ?? '';
    const dir = chats.home(id);
    const flight = id === NEXT ? null : this.ready(id);
    const cut = flight?.v.cut ?? null;
    const sheets = flight && home === 'flight' ? this.sheets(dir) : [];
    const on = fresh ? null : session;
    const before =
      view.items.length > 1 ? transcript({ ...view, items: view.items.slice(0, -1) }) : '';
    const schema = mayPropose(kind) && cut ? proposalSchema : null;
    const a = await ask(this.config, home === 'next' ? chats.home(NEXT) : dir, {
      flight: id,
      what: kind === 'question' && !before ? 'Question' : 'Reply in a chat',
      text: on
        ? replyPrompt(kind, words, cut)
        : talkPrompt(kind, words, { facts: flight?.facts ?? '', cut, sheets, before }),
      may: sheets.length ? 'look' : 'none',
      book: dir,
      step,
      talk,
      ...(schema ? { schema } : {}),
      ...(on ? { session: on } : {}),
    });
    if (!schema) return;
    const got = schema.safeParse(a.data);
    if (got.success && !got.data.ways.some((w) => w.ops.length)) talk.say(got.data.say);
    else this.propose(dir, a.data, talk);
  }
  private sheets(dir: string): string[] {
    const sheets = join(dir, 'studio', 'sheets');
    return existsSync(sheets)
      ? readdirSync(sheets)
          .filter((n) => /^[\w.-]+\.jpg$/.test(n))
          .slice(0, SHEETS * 2)
          .map((n) => `studio/sheets/${n}`)
      : [];
  }

  async critic(id: string, step: Step, talk: Talk): Promise<void> {
    const { dir, facts, cut } = this.withCut(id);
    const a = await ask(this.config, dir, {
      flight: id,
      what: 'Critic',
      text: criticPrompt(facts, cut),
      may: 'none',
      schema: critiqueSchema,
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
  }

  async render(id: string, step: Step): Promise<void> {
    const { dir, v, cut } = this.withCut(id);
    const revision = v.revision;
    const out = join(dir, 'studio', 'render.mp4');
    await checkRoom(this.config, this.flights, id, 'render');
    step.say('The edit engine checks the cut', null);
    await renderCut(
      this.config.tools,
      dir,
      this.engineCut(dir, cut),
      out,
      cut.clips.length + 2,
      v.takes.some((t) => t.hasApp),
      step,
    );
    try {
      renameSync(out, join(dir, 'final.mp4'));
    } catch {
      throw new Error(
        'The film is rendered, but final.mp4 is open in another program. Close it and render again.',
      );
    }
    const chapters = join(dir, 'studio', 'render.chapters.txt');
    writeWhole(join(dir, 'final.chapters.txt'), nameChapters(readFileSync(chapters, 'utf8'), cut));
    rmSync(chapters, { force: true });
    writeWhole(join(dir, 'studio', 'rendered.json'), JSON.stringify({ revision }));
  }

  /** The kit for the cut as it is now. A film that is missing or older than the cut is rendered first. */
  async publish(id: string, angle: string, step: Step, talk: Talk): Promise<void> {
    if (!this.flights.view(id).films.some((f) => f.current)) await this.render(id, step);
    const v = this.flights.view(id);
    const slug =
      v.title
        .normalize('NFKD')
        .replace(/[^\w]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 50) || 'flight';
    await ask(this.config, v.folder, {
      flight: id,
      what: 'Publish kit',
      text: publishPrompt(
        v,
        slug,
        v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
        angle,
      ),
      may: 'publish',
      product: v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
      step,
      talk,
    });
    if (!this.kit(id).pieces.length)
      throw new Error('Claude ended without writing the texts. Try again.');
  }

  kit(id: string): Kit {
    const dir = join(this.flights.folder(id), 'publish');
    const read = (n: string) => readFileSync(join(dir, n), 'utf8');
    const files = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')) : [];
    const pictures = existsSync(join(dir, 'miniatures'))
      ? readdirSync(join(dir, 'miniatures'))
          .filter((n) => /\.(jpe?g|png)$/i.test(n))
          .sort()
      : [];
    const pieces = files.filter((n) => n !== 'README.md').map((n) => readCopy(n, read(n)));
    return {
      // Every miniature is shown, named in the text or not.
      pieces: pieces.map((p, i) => ({
        ...p,
        pictures:
          i === 0
            ? pictures.map((n) => `miniatures/${n}`)
            : p.pictures.filter((f) => existsSync(join(dir, f))),
        video: p.video && existsSync(join(dir, p.video)) ? p.video : null,
      })),
      index: files.includes('README.md') ? read('README.md') : '',
      problems: '',
    };
  }
}
