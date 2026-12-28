import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  endingOf,
  flownBetween,
  MADE,
  openerOf,
  runwayOf,
  SHOT_JOIN,
  TITLE_SECONDS,
  titleLines,
  type Cut,
  type Flown,
  type FlightView,
  type Route,
  type ShotRange,
} from '@flight-studio/core';
import { buildBookends, hasBookends, type Built, type Step } from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused, said } from './refused';

const ENDS = [
  ['intro', 'opener'],
  ['outro', 'outro'],
] as const;

/** The mark of a film that shows no product: an aircraft, in the colours of the map. */
const PLANE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120" width="1024" height="1024"><rect x="-56" y="-56" width="112" height="112" rx="26" fill="#0E386A" stroke="#E2E7EB" stroke-width="4"/><path transform="rotate(-45)" fill="#FFC21A" d="M34,0C34,-3 29,-4.5 24,-4.5L9,-4.5L-8,-31L-15,-31L-6,-4.5L-20,-4L-26,-12L-31,-12L-27.5,0L-31,12L-26,12L-20,4L-6,4.5L-15,31L-8,31L9,4.5L24,4.5C29,4.5 34,3 34,0Z"/></svg>`;
export const PLAIN = {
  name: 'Thanks for watching',
  logo: 'logo.svg',
  accent: '0xFFC21A',
  frame: '0xE2E7EB',
  route: '0x3DDC84',
  sea: ['0x16528F', '0x0E386A'],
};

/** Writes the brand of a film that shows no product into a folder. */
export function plainBrand(folder: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, PLAIN.logo), PLANE);
  writeWhole(join(folder, 'brand.json'), JSON.stringify(PLAIN, null, 2));
}
/** What is said of the product on every end screen. */
export const PRODUCT = {
  tagline: ['Free tablet companion', 'for the FlyByWire A32NX'],
  small: 'Fan-made add-on, for flight simulation only',
} as const;

/** The opening on a map and the end screen of a film, made by the skill's `bookends.mjs` (ADR 0025). */
export class Bookends {
  /**
   * Everything the script reads and writes, apart from the flight's own segments and the user's `package` folder.
   * A highlight has words of its own, so its pages are kept apart from the film's.
   */
  private readonly work: string;
  private readonly at: { readonly title: string; readonly end: string };
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly of: 'film' | 'highlight' = 'film',
  ) {
    this.work = of === 'film' ? 'studio/bookends' : 'studio/bookends/highlight';
    this.at = { title: `${this.work}/title.png`, end: `${this.work}/end.png` };
  }
  /** Why they can't be made on this PC, in words; empty when they can. */
  unable(): string {
    const { skills } = this.config.have;
    return skills && hasBookends(skills)
      ? ''
      : 'Your media skills are too old for this. In Claude Code, run /plugin update media@claude-skills.';
  }

  /** From where to where, as recorded. Its names come from the charts; what nobody knows stays empty. */
  route(id: string, flown: Flown): Route | null {
    const way = flownBetween(this.flights.evidence(id).flatMap((e) => e.samples));
    if (!way) return null;
    const words = ({ stand, runway }: Flown['from']) =>
      [stand && `Stand ${stand}`, runway && `Runway ${runwayOf(runway)}`]
        .filter(Boolean)
        .join(' · ');
    return {
      from: { ...way.from, code: flown.from.icao, sub: words(flown.from) },
      to: { ...way.to, code: flown.to.icao, sub: words({ ...flown.to, stand: '' }) },
    };
  }

  /** What is written on the two pages. */
  private words(v: Pick<FlightView, 'takes'>, cut: Cut) {
    const app = v.takes.some((t) => t.hasApp);
    const { title, sub = '' } = cut.outro;
    return {
      app,
      title: { lines: titleLines(cut.intro.title), sub: cut.intro.sub ?? '' },
      end: app
        ? {
            tagline: PRODUCT.tagline,
            cta: 'Download link in the description',
            thanks: [[title, sub].filter(Boolean).join(' · '), PRODUCT.small],
          }
        : // Without the app the film shows a flight, not a product.
          { tagline: [sub], cta: title, thanks: [] },
    };
  }
  /** Names what each page shows. */
  private keys(v: Pick<FlightView, 'takes'>, cut: Cut): { title: string; end: string } {
    const { app, title, end } = this.words(v, cut);
    const opener = openerOf(cut);
    const way = opener && [opener.from, opener.to];
    const of = (...x: unknown[]) =>
      createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
    return {
      title: opener ? of(app, title, way) : '',
      end: endingOf(cut) ? of(app, end, way) : '',
    };
  }
  /** The pictures of the pages, when they show what this cut says. */
  stills(dir: string, v: Pick<FlightView, 'takes'>, cut: Cut | null): FlightView['screens'] {
    if (!cut) return { title: null, end: null };
    const made = readJson(join(dir, this.work, 'stills.json')) as Partial<
      Record<'title' | 'end', string>
    > | null;
    const now = this.keys(v, cut);
    const get = (k: 'title' | 'end') =>
      now[k] && made?.[k] === now[k] && existsSync(join(dir, this.at[k]))
        ? `${this.at[k]}?${now[k]}`
        : null;
    return { title: get('title'), end: get('end') };
  }

  /** Whether a page of the cut has no picture, or one that says something else. */
  old(v: Pick<FlightView, 'takes' | 'screens'>, cut: Cut): boolean {
    const now = this.keys(v, cut);
    return (now.title !== '' && !v.screens.title) || (now.end !== '' && !v.screens.end);
  }

  /** Draws the pages without rendering the film, and measures the shots. */
  async draw(v: FlightView, cut: Cut, step: Step): Promise<Built> {
    step.say('Drawing the map and the end screen', null);
    const built = await this.run(v, cut, true, step);
    const pages = join(v.folder, this.work, 'package', 'bookends');
    for (const [from, to] of [
      ['title-end.png', this.at.title],
      ['outro.png', this.at.end],
    ] as const)
      if (existsSync(join(pages, from))) renameSync(join(pages, from), join(v.folder, to));
    writeWhole(join(v.folder, this.work, 'stills.json'), JSON.stringify(this.keys(v, cut)));
    return built;
  }
  /**
   * Makes both as segments of the flight, for the edit engine. Returns how long each is; empty when the cut has
   * neither. `clear` takes them away after the render.
   */
  async build(
    v: FlightView,
    cut: Cut,
    step: Step,
  ): Promise<Partial<Record<'intro' | 'outro', number>>> {
    if (!openerOf(cut) && !endingOf(cut)) return {};
    step.say('Making the opening and the end screen', null);
    let seconds: Built['seconds'];
    try {
      ({ seconds } = await this.run(v, cut, false, step));
    } catch (e) {
      if (step.signal.aborted) throw e;
      throw new Error(
        `The opening and the end screen could not be made: ${said(e)}\nTo render without them, choose “Use one plain shot” for the opening and the ending${this.of === 'film' ? ', under Edit clip' : ''}.`,
      );
    }
    return {
      ...(seconds.opener ? { intro: seconds.opener } : {}),
      ...(seconds.outro ? { outro: seconds.outro } : {}),
    };
  }
  clear(dir: string): void {
    for (const seg of Object.values(MADE))
      for (const kind of ['.mp4', '.game.mp4', '.game.mp4.cuts.json'])
        rmSync(join(dir, 'segments', seg + kind), { force: true });
  }

  private async run(v: FlightView, cut: Cut, still: boolean, step: Step): Promise<Built> {
    const why = this.unable();
    if (why) throw new Refused(409, why);
    const dir = v.folder;
    const work = join(dir, this.work);
    const segments = join(work, 'segments');
    const opener = openerOf(cut);
    const ending = endingOf(cut);
    const words = this.words(v, cut);
    // The footage is linked under names of its own: the script writes `opener` and `outro` beside it, and a take
    // may be called that.
    rmSync(segments, { recursive: true, force: true });
    mkdirSync(segments, { recursive: true });
    const names = new Map<string, string>();
    const linked = (list: readonly ShotRange[]) =>
      list.map((s) => {
        let seg = names.get(s.seg);
        if (!seg) {
          seg = `take-${names.size + 1}`;
          names.set(s.seg, seg);
          for (const kind of ['.mp4', '.game.mp4']) {
            const from = join(dir, 'segments', s.seg + kind);
            if (existsSync(from)) linkSync(from, join(segments, seg + kind));
          }
        }
        return { seg, in: s.in, out: s.out };
      });
    const spec = {
      join: SHOT_JOIN,
      ...(opener
        ? {
            opener: {
              shots: linked(opener.shots),
              title: { ...words.title, dur: TITLE_SECONDS, from: opener.from, to: opener.to },
            },
          }
        : {}),
      ...(ending ? { outro: { shots: linked(ending.shots), ...words.end } } : {}),
    };
    const file = join(work, 'bookends.json');
    writeWhole(file, JSON.stringify(spec, null, 2));
    const plain = join(work, 'brand');
    if (!words.app) plainBrand(plain);
    try {
      const built = await buildBookends(
        this.config.tools,
        work,
        file,
        { still, brand: words.app ? 'remote-cockpit' : plain },
        step,
      );
      if (!still) {
        this.clear(dir);
        for (const [key, name] of ENDS)
          for (const kind of ['.mp4', '.game.mp4'])
            if (existsSync(join(segments, name + kind)))
              renameSync(join(segments, name + kind), join(dir, 'segments', MADE[key] + kind));
      }
      return built;
    } finally {
      rmSync(segments, { recursive: true, force: true });
    }
  }
}
