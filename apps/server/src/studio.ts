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
  movesFor,
  PHASES,
  proposalSchema,
  readCopy,
  shotPlanSchema,
  withIds,
  type FlightView,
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
import { ask, type Session } from './claude';
import { readJson, writeWhole, type Config } from './config';
import { readLines, type Flights } from './flights';
import {
  againPrompt,
  criticPrompt,
  firstCutPrompt,
  flightFacts,
  notePrompt,
  publishPrompt,
  shotPlanPrompt,
} from './prompts';
import { Refused, said } from './refused';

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

/** The work behind each button, one method per job. */
export class Studio {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}

  async prepare(id: string, step: Step): Promise<void> {
    const dir = this.flights.folder(id);
    const t = this.config.tools;
    await this.flights.bringIn(id, step);
    this.flights.softenAuto(id);
    for (const mark of this.flights.marks(id)) {
      const take = mark.step;
      const video = join(dir, 'video', take);
      const source = this.flights.source(dir, take);
      if (
        existsSync(join(dir, 'studio', 'takes', `${take}.json`)) ||
        (!source && !existsSync(join(video, 'game.mkv')))
      )
        continue;
      // An editing copy cut short looks like a whole one: only a finished one leaves this mark.
      const whole = join(dir, 'studio', 'takes', `${take}.copied`);
      if (!existsSync(whole)) {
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
      if (!source && !existsSync(join(dir, 'studio', 'health', `${take}.json`))) {
        step.say('Measuring the recording', null);
        mkdirSync(join(dir, 'studio', 'health'), { recursive: true });
        writeWhole(
          join(dir, 'studio', 'health', `${take}.json`),
          JSON.stringify(await measure(t.skills, t.ffprobe, take, video)),
        );
      }
      const files = await makePreviews(t, dir, take, step);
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
  }

  private cameraCuts(dir: string, v: FlightView): Record<string, number[]> {
    return Object.fromEntries(
      v.takes.map((t) => [
        t.seg,
        (
          readJson(join(dir, 'segments', `${t.seg}.game.mp4.cuts.json`)) as {
            cuts?: number[];
          } | null
        )?.cuts ?? [],
      ]),
    );
  }
  private ready(id: string): { dir: string; v: FlightView; facts: string } {
    const v = this.flights.view(id);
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
  async firstCut(id: string, wish: string, step: Step): Promise<void> {
    const { dir, v, facts } = this.ready(id);
    const t = this.config.tools;
    const per = Math.max(1, Math.floor(SHEETS / v.takes.length));
    const sheets = [];
    rmSync(join(dir, 'studio', 'sheets'), { recursive: true, force: true });
    for (const take of v.takes.slice(0, SHEETS))
      sheets.push({
        seg: take.seg,
        ...(await contactSheets(t, dir, take.seg, take.seconds, per, step)),
      });
    const lengths = Object.fromEntries(v.takes.map((x) => [x.seg, x.seconds]));
    let text = firstCutPrompt(facts, sheets, wish.slice(0, 2000));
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
        ...(session ? { session } : {}),
      });
      session = a.session;
      const got = firstCutSchema.safeParse(a.data);
      if (!got.success)
        problems = got.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
      else {
        const { story, ...edl } = got.data;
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
          return;
        }
      }
      text = againPrompt(problems);
    }
    throw new Error(
      `Claude made ${TRIES} cuts and the edit engine refused each one. The last reason:\n${problems.slice(0, 1500)}`,
    );
  }

  /** The shots Claude would film on the coming flight, for the live director to follow. */
  async planShots(words: string, moves: readonly Move[], step: Step): Promise<void> {
    const dir = join(this.config.data, 'next');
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
      what: 'Shot plan',
      text: shotPlanPrompt(words, phases, moves),
      may: 'none',
      schema: answer,
      step,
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

  async note(id: string, note: string, step: Step): Promise<void> {
    const { dir, facts, cut } = this.withCut(id);
    const a = await ask(this.config, dir, {
      flight: id,
      what: 'Note to the editor',
      text: notePrompt(facts, cut, note.slice(0, 4000)),
      may: 'none',
      schema: proposalSchema,
      step,
    });
    const got = proposalSchema.safeParse(a.data);
    if (!got.success)
      throw new Error(
        'Claude proposed something the editor can’t do. Say it another way and try again.',
      );
    writeWhole(join(dir, 'studio', 'proposal.json'), JSON.stringify(got.data, null, 2));
  }

  async critic(id: string, step: Step): Promise<void> {
    const { dir, facts, cut } = this.withCut(id);
    const a = await ask(this.config, dir, {
      flight: id,
      what: 'Critic',
      text: criticPrompt(facts, cut),
      may: 'none',
      schema: critiqueSchema,
      step,
    });
    writeWhole(
      join(dir, 'studio', 'critique.json'),
      JSON.stringify(critiqueSchema.parse(a.data), null, 2),
    );
  }

  async render(id: string, step: Step): Promise<void> {
    const { dir, v, cut } = this.withCut(id);
    const revision = v.revision;
    const out = join(dir, 'studio', 'render.mp4');
    step.say('The edit engine checks the cut', null);
    await renderCut(
      this.config.tools,
      dir,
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
    renameSync(join(dir, 'studio', 'render.chapters.txt'), join(dir, 'final.chapters.txt'));
    writeWhole(join(dir, 'studio', 'rendered.json'), JSON.stringify({ revision }));
  }

  async publish(id: string, step: Step): Promise<void> {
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
      what: 'Publish kit',
      text: publishPrompt(
        v,
        slug,
        v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
      ),
      may: 'publish',
      product: v.takes.some((t) => t.hasApp) ? 'remote-cockpit' : 'shot-director',
      step,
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
