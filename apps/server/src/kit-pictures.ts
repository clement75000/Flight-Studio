import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { type KitBack, type ShortClip } from '@flight-studio/core';
import { canDrawThumbs, drawThumb, frameOf, sameFile, type Step } from '@flight-studio/media';
import { PLAIN } from './bookends';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused } from './refused';

const source = z.looseObject({ file: z.string().min(1) });
/** A picture as the skill's `thumb.mjs` was told to make it. Only what is changed here is named. */
const designSchema = z.looseObject({
  format: z.enum(['cover', 'thumbnail']),
  out: z.string().min(1),
  picture: source.optional(),
  inset: source.optional(),
});
type Design = z.infer<typeof designSchema>;
interface Found {
  readonly spec: Design;
  /** The folder its paths start from. */
  readonly base: string;
}
/** A clip of a film or of a Short, as far as it matters here. */
type Clip = { readonly seg: string; readonly in: number; readonly out: number } & Partial<
  Pick<ShortClip, 'layout' | 'inside'>
>;

/** More shots than this are not offered: they are taken evenly from the whole film. */
const MOST_SHOTS = 24;
/** The rows at the top of the game where the simulator writes the camera's name; `thumb.mjs` drops as many. */
const MARKER = 56;
/** The script puts the words in a page's code with a `replace`, where these two mean something else. */
const plain = (text: string) => text.replaceAll('<', '‹').replaceAll('$', '$$$$');

export const isOwn = (file: string): boolean => /-own-\d+\.\w+$/.test(file);

export interface OwnPictures {
  /** How the names of the files begin. */
  readonly stem: string;
  readonly upright: boolean;
  /** The large lines. One that is empty is left out. */
  readonly lines: readonly string[];
  readonly sub: string;
  readonly backs: readonly KitBack[];
  /** The shots of a Short, which know where the aircraft is. */
  readonly shots: readonly ShortClip[];
}

/** Pictures for a post with the user's own words (ADR 0027). Claude has no part in it, so they cost nothing. */
export class KitPictures {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}
  check(): void {
    const { skills } = this.config.have;
    if (!skills || !canDrawThumbs(skills))
      throw new Refused(
        409,
        'Your media skills are too old to make pictures. In Claude Code, run /plugin update media@claude-skills.',
      );
  }

  /** How pictures of this flight were made, as Claude left it in `package/`. Nothing outside the flight is read. */
  private specs(id: string): Found[] {
    const folder = this.flights.folder(id);
    const dir = join(folder, 'package');
    if (!existsSync(dir)) return [];
    const usable = (file: string) => {
      const way = relative(folder, file);
      return !way.startsWith('..') && !isAbsolute(way) && existsSync(file);
    };
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => {
        const file = join(dir, name);
        const r = designSchema.safeParse(readJson(file));
        if (!r.success) return [];
        const base = dirname(file);
        const from = [r.data.picture, r.data.inset].flatMap((x) => (x ? [x.file] : []));
        return from.every((f) => usable(resolve(base, f))) ? [{ spec: r.data, base }] : [];
      });
  }
  /** The one that has a picture of the kit as its very result: the kit's copy may have another name. */
  private design(id: string, picture: string, specs: readonly Found[]): Found | undefined {
    const at = join(this.flights.folder(id), 'publish', picture);
    return specs.find(({ spec, base }) => {
      const made = resolve(base, spec.out).replace(/\.\w+$/, extname(picture));
      return existsSync(made) && statSync(made).size === statSync(at).size && sameFile(made, at);
    });
  }
  /** The pictures of the kit that can be made again with other words. */
  designs(id: string, pictures: readonly string[]): KitBack[] {
    const specs = this.specs(id);
    return pictures
      .filter((picture) => this.design(id, picture, specs))
      .map((picture) => ({ id: picture, picture }));
  }
  /** The middle of each shot of a video. Those from outside come first: they show the aircraft. */
  shots(id: string, clips: readonly Clip[]): KitBack[] {
    const takes = new Set(this.flights.takes(id).map((t) => t.seg));
    const usable = clips.filter(
      // A shot whose picture is a chart, or half of it the app, says little behind large words.
      (c) => takes.has(c.seg) && !('still' in c) && c.layout !== 'split',
    );
    const sorted = [...usable.filter((c) => !c.inside), ...usable.filter((c) => c.inside)];
    const every = Math.max(1, sorted.length / MOST_SHOTS);
    const some = sorted.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every));
    const all = some.map((c) => {
      const at = Math.round(((c.in + c.out) / 2) * 100) / 100;
      return { id: `${c.seg}@${at}`, seg: c.seg, at };
    });
    return [...new Map(all.map((b) => [b.id, b])).values()];
  }

  async make(id: string, o: OwnPictures, step: Step): Promise<void> {
    const dir = join(this.flights.folder(id), 'publish', 'miniatures');
    mkdirSync(dir, { recursive: true });
    for (const [i, back] of o.backs.entries()) {
      step.say(
        o.backs.length > 1 ? `Making picture ${i + 1} of ${o.backs.length}` : 'Making the picture',
        i / o.backs.length,
      );
      const work = mkdtempSync(join(tmpdir(), 'flight-studio-'));
      try {
        const spec =
          'picture' in back
            ? this.again(id, back.picture)
            : await this.framed(id, back, o, work, step);
        const { sub: _sub, ...rest } = spec;
        const made = await drawThumb(
          this.config.tools,
          work,
          {
            ...rest,
            headline: o.lines.filter(Boolean).map((x) => plain(x).toUpperCase()),
            ...(o.sub ? { sub: plain(o.sub).toUpperCase() } : {}),
          },
          this.brand(id, work),
          step,
        );
        copyFileSync(made, this.next(dir, o.stem, extname(made)));
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    }
  }
  /** A name nothing has yet: what is there stays. */
  private next(dir: string, stem: string, ending: string): string {
    const taken = readdirSync(dir);
    let n = 1;
    while (taken.some((f) => f.startsWith(`${stem}-own-${n}.`))) n++;
    return join(dir, `${stem}-own-${n}${ending}`);
  }
  /** Claude's picture, with its files where they are. */
  private again(id: string, picture: string): Design {
    const found = this.design(id, picture, this.specs(id));
    if (!found) throw new Error('What this picture was made from is gone. Choose a shot instead.');
    const { spec, base } = found;
    const there = (x: z.infer<typeof source>) => ({ ...x, file: resolve(base, x.file) });
    return {
      ...spec,
      ...(spec.picture ? { picture: there(spec.picture) } : {}),
      ...(spec.inset ? { inset: there(spec.inset) } : {}),
    };
  }
  /** A moment of the footage: round the aircraft where a Short knows its place, else what the video shows. */
  private async framed(
    id: string,
    back: { readonly seg: string; readonly at: number },
    o: OwnPictures,
    work: string,
    step: Step,
  ): Promise<Design> {
    const video = [`segments/${back.seg}.game.mp4`, `studio/takes/${back.seg}.proxy.mp4`]
      .map((f) => join(this.flights.folder(id), f))
      .find((f) => existsSync(f));
    if (!video) throw new Error('The footage is not ready. Make its editing files first.');
    await frameOf(this.config.tools, video, back.at, join(work, 'frame.png'), step);
    const shot = o.shots.find((c) => c.seg === back.seg && c.in <= back.at && back.at <= c.out);
    const box = shot?.box;
    return {
      ...{ format: o.upright ? 'cover' : 'thumbnail', out: '' },
      picture: {
        file: join(work, 'frame.png'),
        trimTop: MARKER,
        subject:
          box && box.right - box.left > 1 && box.bottom - box.top > 1
            ? [box.left, box.top, box.right, box.bottom]
            : [0, MARKER, 1920, 1080],
        ...(o.upright ? {} : { bleed: true }),
      },
    };
  }
  /** A flight without the app shows no product: then the picture has no name and no logo. */
  private brand(id: string, work: string): string {
    if (this.flights.takes(id).some((t) => t.hasApp)) return 'remote-cockpit';
    const folder = join(work, 'brand');
    mkdirSync(folder);
    writeFileSync(
      join(folder, PLAIN.logo),
      '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"/>',
    );
    writeWhole(join(folder, 'brand.json'), JSON.stringify({ ...PLAIN, name: ' ' }));
    return folder;
  }
}
