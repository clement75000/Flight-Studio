import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Step } from '@flight-studio/media';
import {
  isUpright,
  progressOf,
  type FlightProgress,
  type FlightView,
  kitChoicesSchema,
  readCopy,
  type Kit,
  type KitBack,
  type KitChoices,
  type KitPictures as Wanted,
  type KitVideo,
  videoOf,
} from '@flight-studio/core';
import { readJson, writeWhole, type Config } from './config';
import { renderedSchema, type Flights } from './flights';
import type { Highlight } from './highlight';
import { isOwn, KitPictures } from './kit-pictures';
import { PostedVideos } from './posted';
import { Refused } from './refused';
import type { Shorts } from './shorts';

/** A finished video beside the film, as the kit is asked for it. */
export interface VideoToPost {
  /** `highlight`, or the number of a Short. */
  readonly of: string;
  /** The name of its texts, its video and its pictures in the kit, without their endings. */
  readonly stem: string;
  readonly name: string;
  /** Inside the flight's folder. */
  readonly file: string;
  readonly credit: string;
  /** The words a Short already has. The highlight has none. */
  readonly words: { readonly text: string; readonly tags: readonly string[] } | null;
}

const HIGHLIGHT = 'highlight';
/** How the names of a video's files begin, whatever the flight is called now. */
const startOf = (of: string) => (of === HIGHLIGHT ? 'highlight-' : `short-${of}-`);
const stemOf = (file: string) => file.replace(/^youtube-|\.md$/g, '');
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
export const slugOf = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 50) || 'flight';

/** The publish kit of a flight: what Claude wrote in `publish/`, what the user chose, and which videos it is for. */
export class PublishKit {
  private readonly own: KitPictures;
  private readonly posted: PostedVideos;
  constructor(
    config: Config,
    private readonly flights: Flights,
    private readonly highlight: Highlight,
    private readonly shorts: Shorts,
  ) {
    this.own = new KitPictures(config, flights);
    this.posted = new PostedVideos(flights, highlight);
  }
  private choicesFile = (id: string) => join(this.flights.folder(id), 'studio', 'kit.json');
  private texts(id: string): string[] {
    const dir = join(this.flights.folder(id), 'publish');
    // The long film first: it is what the pictures and the film belong to.
    const long = (n: string) => Number(!n.startsWith('youtube-'));
    return (existsSync(dir) ? readdirSync(dir) : [])
      .filter((n) => n.endsWith('.md') && n !== 'README.md')
      .sort((a, b) => long(a) - long(b) || a.localeCompare(b));
  }

  /** The credit that the music in the rendered film asks for. */
  credit(id: string): string {
    const file = join(this.flights.folder(id), 'studio', 'rendered.json');
    const r = renderedSchema.safeParse(readJson(file));
    return r.success ? r.data.credit : '';
  }

  /** What the user chose for posting. `publish/` stays as Claude made it. */
  settle(id: string, choices: KitChoices): void {
    writeWhole(this.choicesFile(id), JSON.stringify(choices, null, 2));
  }

  /** The highlight and the Shorts that have a video, and whether it is what is on their page. */
  private finished(v: FlightView): (VideoToPost & { at: number; current: boolean })[] {
    const { id } = v;
    const slug = slugOf(v.title);
    const files = this.texts(id);
    const stem = (of: string) =>
      files.find((n) => n.startsWith(startOf(of)))?.replace(/\.md$/, '') ?? startOf(of) + slug;
    const h = this.highlight.view(id, v);
    const { shorts, views } = this.shorts.view(id, v);
    return [
      { of: HIGHLIGHT, name: 'Highlight', words: null, video: h },
      ...shorts.list.map((s) => ({
        of: s.id,
        name: s.name,
        words: { text: s.caption, tags: s.tags },
        video: views.find((x) => x.id === s.id),
      })),
    ].flatMap(({ video, ...x }) =>
      video?.file
        ? [
            {
              ...{ ...x, stem: stem(x.of), file: video.file },
              ...{ credit: video.credit, at: video.at, current: video.current },
            },
          ]
        : [],
    );
  }
  private videos(v: FlightView): (VideoToPost & KitVideo)[] {
    const { id } = v;
    const dir = join(this.flights.folder(id), 'publish');
    const files = this.texts(id);
    return this.finished(v).map(({ at, current, ...x }) => {
      const text = files.find((n) => n === `${x.stem}.md`) ?? null;
      const own = text && readCopy(text, readFileSync(join(dir, text), 'utf8')).video;
      const copy = own && existsSync(join(dir, own)) ? statSync(join(dir, own)) : null;
      const made = statSync(join(this.flights.folder(id), x.file));
      const newer = copy !== null && made.size !== copy.size && at >= copy.mtimeMs;
      return {
        ...x,
        text,
        state: !current ? 'old' : !text ? 'missing' : newer ? 'changed' : 'in',
      };
    });
  }
  /** What a kit is made for beside the film. `left`: only what it doesn't have as it is now. */
  toPost(id: string, left: boolean): VideoToPost[] {
    return this.videos(this.flights.view(id)).filter(
      (x) => x.state !== 'old' && (!left || x.state !== 'in'),
    );
  }

  /** The user posted a video, or says that they did not after all: then `link` is null. */
  setPosted(id: string, of: string, link: string | null): void {
    const kit = this.view(id);
    if (!kit.pieces.some((p) => videoOf(kit, p.file) === of))
      throw new Refused(404, 'That video is not in the kit any more.');
    if (link === null) this.posted.forget(id, of);
    else this.posted.mark(id, of, link);
  }
  /** How far each video of the flight is, from the cut to the site. */
  progress(id: string): FlightProgress {
    // Read once: each look at a flight goes through all its logs.
    const v = this.flights.view(id);
    return progressOf({
      v,
      kit: this.contents(v),
      highlight: this.highlight.view(id, v),
      shorts: this.shorts.view(id, v),
    });
  }
  /** Before a Short is deleted: that it was posted stays with its texts. */
  leaveShort(id: string, short: string): void {
    const text = this.videos(this.flights.view(id)).find((x) => x.of === short)?.text ?? null;
    this.posted.move(id, short, text);
  }

  /** What the pictures of a post can show: Claude's own, as far as they can be made again, then its shots. */
  private backs(v: FlightView, pictures: readonly string[], of: string | undefined): KitBack[] {
    const { id } = v;
    const clips =
      of === undefined
        ? v.cut?.clips
        : of === HIGHLIGHT
          ? this.highlight.get(id)?.cut.clips
          : this.shorts.all(id).list.find((s) => s.id === of)?.clips;
    return [...this.own.designs(id, pictures), ...this.own.shots(id, clips ?? [])];
  }
  /** Refuses what can't be made, before it waits for its turn. */
  checkPictures(id: string, w: Wanted): void {
    const backs = this.view(id).backs[w.file];
    if (!backs) throw new Refused(404, 'That video is not in the kit any more.');
    if (w.on.some((x) => !backs.some((b) => b.id === x)))
      throw new Refused(409, 'The shots of this video have changed. Load the page again.');
    this.own.check();
  }
  /** Deletes a picture of the kit, whoever made it. Only what the kit shows can be named. */
  removePicture(id: string, picture: string): void {
    // Found by comparing: what was sent is never used as a path itself.
    const own = this.view(id)
      .pieces.flatMap((p) => p.pictures)
      .find((f) => f === picture);
    if (!own) throw new Refused(404, 'That picture is not in the kit any more.');
    rmSync(join(this.flights.folder(id), 'publish', own), { force: true });
  }
  /** Makes pictures with the user's words, beside those that are there. */
  async makePictures(id: string, w: Wanted, step: Step): Promise<void> {
    this.checkPictures(id, w);
    const { backs, videos } = this.view(id);
    const of = videos.find((x) => x.text === w.file)?.of;
    const chosen = (backs[w.file] ?? []).filter((b) => w.on.includes(b.id));
    const short = this.shorts.all(id).list.find((s) => s.id === of);
    await this.own.make(
      id,
      {
        ...{ stem: stemOf(w.file), upright: isUpright(w.file, of) },
        ...{ lines: [w.first, w.second], sub: w.sub, backs: chosen, shots: short?.clips ?? [] },
      },
      step,
    );
  }

  view(id: string): Kit {
    const v = this.flights.view(id);
    const kit = this.contents(v);
    const of = (file: string) => kit.videos.find((x) => x.text === file)?.of;
    return {
      ...kit,
      backs: Object.fromEntries(
        kit.pieces.map((p) => [p.file, this.backs(v, p.pictures, of(p.file))]),
      ),
    };
  }
  /** The kit, without looking for what the user's words can go on. */
  private contents(v: FlightView): Omit<Kit, 'backs'> {
    const { id } = v;
    const folder = this.flights.folder(id);
    const dir = join(folder, 'publish');
    const read = (n: string) => readFileSync(join(dir, n), 'utf8');
    const there = (f: string | null) => (f && existsSync(join(dir, f)) ? f : null);
    const files = this.texts(id);
    const pictures = existsSync(join(dir, 'miniatures'))
      ? readdirSync(join(dir, 'miniatures'))
          .filter((n) => /\.(jpe?g|png)$/i.test(n))
          // The user's own come after Claude's, where they are looked for.
          .sort(
            (a, b) =>
              Number(isOwn(a)) - Number(isOwn(b)) || a.localeCompare(b, 'en', { numeric: true }),
          )
          .map((n) => `miniatures/${n}`)
      : [];
    const all = files.map((n) => readCopy(n, read(n)));
    const named = (file: string) => (f: string) => f.startsWith(`miniatures/${stemOf(file)}-`);
    const others = all.slice(1);
    const pieces = all.map((p, i) => ({
      ...p,
      // Every miniature is shown, named in the text or not: with its own post, or else with the film.
      pictures: pictures.filter(
        (f) =>
          p.pictures.includes(f) ||
          (i > 0
            ? named(p.file)(f)
            : !others.some((o) => o.pictures.includes(f) || named(o.file)(f))),
      ),
      pick: there(p.pick),
      video: there(p.video),
    }));
    const kept = kitChoicesSchema.safeParse(readJson(this.choicesFile(id)) ?? {});
    // The kit has its own copy of the film it was made for. A film with music mixed in has another
    // size than final.mp4, so only a later render leaves the kit behind.
    const film = join(folder, 'final.mp4');
    const copy = pieces[0]?.video;
    // A film without music can be a picture that was made earlier: then the time of the render counts.
    const rendered = join(folder, 'studio', 'rendered.json');
    const outdated = (own: string) => {
      const [now, then] = [statSync(film), statSync(own)];
      const at = Math.max(now.mtimeMs, existsSync(rendered) ? statSync(rendered).mtimeMs : 0);
      return now.size !== then.size && at >= then.mtimeMs;
    };
    const videos = this.videos(v);
    const credited = (file: string, credit: string) =>
      !credit || credit.split('\n').every((line) => flat(read(file)).includes(flat(line)));
    const credits = [
      { file: files[0], credit: this.credit(id) },
      ...videos.filter((x) => x.state === 'in').map((x) => ({ file: x.text, credit: x.credit })),
    ];
    const problems = credits.flatMap(({ file, credit }) =>
      file && !credited(file, credit)
        ? [
            [
              file,
              `Its music and sounds must be credited. Add this to the description: ${credit}`,
            ] as const,
          ]
        : [],
    );
    return {
      pieces,
      videos: videos.map(({ of, name, text, state }) => ({ of, name, text, state })),
      posted: this.posted.all(id),
      stale: Boolean(copy && existsSync(film) && outdated(join(dir, copy))),
      choices: kept.success ? kept.data : kitChoicesSchema.parse({}),
      index: existsSync(join(dir, 'README.md')) ? read('README.md') : '',
      problems: Object.fromEntries(problems),
    };
  }
}
