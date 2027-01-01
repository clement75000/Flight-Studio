import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { canDescribeVideos, kitTexts, type KitText, type Step } from '@flight-studio/media';
import {
  choicesIn,
  chosenFor,
  isOwn,
  pieceOf,
  readPublish,
  type CopyPiece,
  type PublishVideo,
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
import { KitPictures } from './kit-pictures';
import { PostedVideos, type Texts } from './posted';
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

/** Texts of the kit, from the video's `.json` or, in an older kit, from the Markdown alone. */
interface Entry {
  readonly piece: CopyPiece;
  /** The `.json` as it is and as it was read; null without a good one. */
  readonly json: { readonly raw: PublishVideo; readonly video: PublishVideo } | null;
  /** What to look for a credit in. */
  readonly words: string;
  /** Why the `.json` that is there can't be used. */
  readonly fault: string;
}
/** `studio/kit.json`: the user's choices, and Claude's own pick where the video's `.json` has the user's now. */
const keptSchema = kitChoicesSchema.extend({
  picks: z.record(z.string(), z.string().nullable()).default({}),
});

const HIGHLIGHT = 'highlight';
/** How the names of a video's files begin, whatever the flight is called now. */
const startOf = (of: string) => (of === HIGHLIGHT ? 'highlight-' : `short-${of}-`);
const stemOf = (file: string) => file.replace(/^youtube-|\.md$/g, '');
/** Which video each text of the kit is for. */
const textsOf = (kit: Pick<Kit, 'pieces' | 'videos'>): Texts =>
  kit.pieces.map(({ file }) => ({ file, of: videoOf(kit, file) }));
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
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly highlight: Highlight,
    private readonly shorts: Shorts,
  ) {
    this.own = new KitPictures(config, flights);
    this.posted = new PostedVideos(flights, highlight);
  }
  private choicesFile = (id: string) => join(this.flights.folder(id), 'studio', 'kit.json');
  private dir = (id: string) => join(this.flights.folder(id), 'publish');
  private kept(id: string): z.infer<typeof keptSchema> {
    const r = keptSchema.safeParse(readJson(this.choicesFile(id)) ?? {});
    return r.success ? r.data : keptSchema.parse({});
  }
  /** The texts by their `.md`, which a `.json` may have beside it or may still lack. */
  private texts(id: string): string[] {
    const dir = this.dir(id);
    // The long film first: it is what the pictures and the film belong to.
    const long = (n: string) => Number(!n.startsWith('youtube-'));
    const all = existsSync(dir) ? readdirSync(dir) : [];
    const described = all.filter((n) => /^(youtube|highlight|short)-.*\.json$/.test(n));
    return [
      ...new Set([
        ...all.filter((n) => n.endsWith('.md') && n !== 'README.md'),
        ...described.map((n) => n.replace(/json$/, 'md')),
      ]),
    ].sort((a, b) => long(a) - long(b) || a.localeCompare(b));
  }
  private read(id: string, file: string): Entry {
    const at = join(this.dir(id), file);
    const stem = file.replace(/\.md$/, '');
    const beside = join(this.dir(id), `${stem}.json`);
    let fault = '';
    if (existsSync(beside)) {
      const raw = readJson(beside);
      const r = readPublish(stem, raw);
      if ('video' in r) {
        const { video } = r;
        const words = video.youtube.description;
        return { piece: pieceOf(video), json: { raw: raw as PublishVideo, video }, words, fault };
      }
      fault = `${stem}.json has a mistake (${r.fault}), so its text file is shown instead. Make the kit again, or correct that file.`;
    }
    const words = existsSync(at) ? readFileSync(at, 'utf8') : '';
    return { piece: readCopy(file, words), json: null, words, fault };
  }

  /** The credit that the music in the rendered film asks for. */
  credit(id: string): string {
    const file = join(this.flights.folder(id), 'studio', 'rendered.json');
    const r = renderedSchema.safeParse(readJson(file));
    return r.success ? r.data.credit : '';
  }

  /** Refuses to ask Claude for a kit that the skills have no format for. */
  checkSkills(): void {
    const { skills } = this.config.have;
    if (!skills || !canDescribeVideos(skills))
      throw new Refused(
        409,
        'Your media skills are too old to make the publish kit. In Claude Code, run /plugin update media@claude-skills.',
      );
  }
  /**
   * What the user chose for posting. The title and the thumbnail go into the video's own file, for whatever reads it next
   * (ADR 0029), with the pictures that are there now. The rest stays beside the kit, and so does all of an older kit.
   */
  async settle(id: string, choices: KitChoices): Promise<void> {
    const { picks } = this.kept(id);
    const changed: PublishVideo[] = [];
    for (const { piece, json, claudes } of this.pieces(id)) {
      if (!json) continue;
      picks[piece.file] = claudes;
      const { raw, video } = json;
      const { title, pick, all } = chosenFor(video, choices, piece.pictures, claudes);
      const next = {
        ...raw,
        pictures: { ...raw.pictures, pick, all },
        youtube: { ...raw.youtube, title },
      };
      if (JSON.stringify(next) === JSON.stringify(raw)) continue;
      writeWhole(join(this.dir(id), `${video.id}.json`), `${JSON.stringify(next, null, 2)}\n`);
      changed.push(next);
    }
    writeWhole(this.choicesFile(id), JSON.stringify({ ...choices, picks }, null, 2));
    await this.writeTexts(id, changed);
  }
  /** Before Claude writes the kit again: the choices that are in its files now are kept beside it. */
  async keepChoices(id: string): Promise<void> {
    await this.settle(id, this.choices(id));
  }
  /** After it: what Claude wrote has its own picks, so the user's go back in, with the pictures they made. */
  async putBack(id: string): Promise<void> {
    await this.settle(id, this.kept(id));
  }
  /** The `.md` beside each of these, made from it by the skill. One that somebody wrote by hand is left alone. */
  private async writeTexts(id: string, videos: readonly PublishVideo[]): Promise<void> {
    const { skills } = this.config.have;
    // Without the skill the choice is kept all the same: the app reads the `.json`, and the skill's own check says
    // that the text is behind.
    if (!videos.length || !skills || !canDescribeVideos(skills)) return;
    const made = await kitTexts(skills, videos).catch((): KitText[] => []);
    for (const [i, x] of videos.entries()) {
      const [file, text] = [join(this.dir(id), `${x.id}.md`), made[i]];
      // Chosen again meanwhile: then the later one writes it.
      const now = readJson(join(this.dir(id), `${x.id}.json`));
      if (!text || JSON.stringify(now) !== JSON.stringify(x)) continue;
      if (!existsSync(file) || readFileSync(file, 'utf8').includes(text.mark))
        writeWhole(file, text.text);
    }
  }
  /** The user's choices as they are now: in the files of the videos, and beside them. */
  choices(id: string): KitChoices {
    return this.chosen(id, this.pieces(id));
  }
  private chosen(id: string, all: readonly Pick<Entry, 'json'>[]): KitChoices {
    const { picks: _picks, ...kept } = this.kept(id);
    return all.reduce<KitChoices>((c, { json }) => (json ? choicesIn(json.video, c) : c), kept);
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
    const dir = this.dir(id);
    const files = this.texts(id);
    return this.finished(v).map(({ at, current, ...x }) => {
      const text = files.find((n) => n === `${x.stem}.md`) ?? null;
      const own = text && this.read(id, text).piece.video;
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
    if (link === null) this.posted.forget(id, textsOf(kit), of);
    else this.posted.mark(id, textsOf(kit), of, link);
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
    const kit = this.contents(this.flights.view(id));
    const text = kit.videos.find((x) => x.of === short)?.text ?? null;
    this.posted.move(id, textsOf(kit), short, text);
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
  async removePicture(id: string, picture: string): Promise<void> {
    // Found by comparing: what was sent is never used as a path itself.
    const own = this.view(id)
      .pieces.flatMap((p) => p.pictures)
      .find((f) => f === picture);
    if (!own) throw new Refused(404, 'That picture is not in the kit any more.');
    const choices = this.choices(id);
    rmSync(join(this.dir(id), own), { force: true });
    // Chosen or not, its name may be given to a new one.
    const pictures = Object.entries(choices.pictures).filter(([, f]) => f !== own);
    await this.settle(id, { ...choices, pictures: Object.fromEntries(pictures) });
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
    // The video's own file names them too.
    await this.settle(id, this.choices(id));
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
  /** Each post with the pictures that are there for it, and Claude's own pick. */
  private pieces(id: string): (Entry & { readonly claudes: string | null })[] {
    const dir = this.dir(id);
    const there = (f: string | null) => (f && existsSync(join(dir, f)) ? f : null);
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
    const all = this.texts(id).map((n) => this.read(id, n));
    const named = (file: string) => (f: string) => f.startsWith(`miniatures/${stemOf(file)}-`);
    const others = all.slice(1).map((x) => x.piece);
    const kept = this.kept(id);
    return all.map((x, i) => {
      const p = x.piece;
      // The file has the user's choice, or what Claude wrote since.
      const mine = x.json && p.pick !== null && kept.pictures[p.file] === p.pick;
      const claudes = there((mine && kept.picks[p.file]) || null) ?? there(p.pick);
      const piece = {
        ...p,
        // Every miniature is shown, named in the text or not: with its own post, or else with the film.
        pictures: pictures.filter(
          (f) =>
            p.pictures.includes(f) ||
            (i > 0
              ? named(p.file)(f)
              : !others.some((o) => o.pictures.includes(f) || named(o.file)(f))),
        ),
        pick: claudes,
        video: there(p.video),
      };
      return { ...x, piece, claudes };
    });
  }
  /** The kit, without looking for what the user's words can go on. */
  private contents(v: FlightView): Omit<Kit, 'backs'> {
    const { id } = v;
    const folder = this.flights.folder(id);
    const dir = this.dir(id);
    const all = this.pieces(id);
    const pieces = all.map((x) => x.piece);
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
    const wordsOf = (file: string) => all.find((x) => x.piece.file === file)?.words ?? '';
    const credited = (file: string, credit: string) =>
      !credit || credit.split('\n').every((line) => flat(wordsOf(file)).includes(flat(line)));
    const credits = [
      { file: pieces[0]?.file, credit: this.credit(id) },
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
    const faults = all.flatMap((x) => (x.fault ? [[x.piece.file, x.fault] as const] : []));
    const kit = {
      pieces,
      videos: videos.map(({ of, name, text, state }) => ({ of, name, text, state })),
    };
    const index = join(dir, 'README.md');
    return {
      ...kit,
      posted: this.posted.all(id, textsOf(kit)),
      stale: Boolean(copy && existsSync(film) && outdated(join(dir, copy))),
      choices: this.chosen(id, all),
      index: existsSync(index) ? readFileSync(index, 'utf8') : '',
      problems: Object.fromEntries([...faults, ...problems]),
    };
  }
}
