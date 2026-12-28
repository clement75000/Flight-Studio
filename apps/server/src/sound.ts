import { createHash, randomUUID } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import {
  cameraOf,
  joined,
  keepScore,
  layout,
  MAX_MUSIC_BYTES,
  MAX_TRACKS,
  MUSIC_FILE,
  MUSIC_STYLES,
  musicBriefSchema,
  musicParts,
  musicPlanSchema,
  onFilm,
  scoreSpec,
  soundSchema,
  strongest,
  type Tune,
  trackFor,
  type FlightView,
  type HeardTrack,
  type MusicBrief,
  type MusicPlan,
  type MusicStyle,
  type Placed,
  type Score,
  type Sound as Chosen,
  type SoundView,
  type Terms,
  type Track,
} from '@flight-studio/core';
import {
  composeSamples,
  composeScore,
  creditOf,
  duration,
  fitTrack,
  hasMusicSkill,
  hearTrack,
  joinMusic,
  mixSound,
  musicEnds,
  run,
  searchMusic,
  type MusicPiece,
  type Python,
  type SoundCue,
  type Step,
} from '@flight-studio/media';
import { MUSIC_FIX, readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused } from './refused';

const folders = (d: string): string[] => {
  try {
    return readdirSync(d, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
};
const files = (d: string): string[] => {
  try {
    return readdirSync(d, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name);
  } catch {
    return [];
  }
};
const text = z.string().catch('');
/** What the skill writes beside a sample it composed, and beside a track it found. */
const sampleFile = z.object({
  style: text,
  key: text,
  bpm: z.number().min(20).max(400),
  meter: z.array(z.number()).min(1),
});
const foundFile = z.object({
  title: text,
  creator: text,
  licence: z.enum(['by', 'cc0', 'pdm']),
  landing: text,
  credit: text,
});
/** The page of a track is a link on the page: only ever to the web. */
const webPage = (s: string) => (/^https?:\/\//i.test(s) ? s : '');

/** The user's own music, and their own effects. */
export const OWN_FOLDERS = ['own', 'effects'] as const;
export type OwnFolder = (typeof OWN_FOLDERS)[number];

/** The music of one render, as it was chosen when the render started. */
export interface Laid {
  readonly tracks: readonly Track[];
  readonly level: Chosen['level'];
  readonly terms: Readonly<Record<string, Terms>>;
  /** Where each of several tracks plays; null when nobody has chosen that. */
  readonly plan: MusicPlan | null;
  readonly brief: MusicBrief | null;
  /** Names all of it, so a film made before a change is known. */
  readonly stamp: string;
}

/** Names the music of a Short or the highlight. The words changed when it stopped to begin at the track's quiet start. */
export const inFront = (stamp: string): string => stamp && `${stamp} at its strongest`;

/** How long a piece takes to go out under the next one, as the skill fades it. */
const TAIL = 3;
/** How long one that starts in the middle of its track takes to come in. */
const COME_IN = 0.8;
/** A hole in the music that is worth filling with the piece after it. */
const HOLE = 3;
const heardSchema = z.record(
  z.string(),
  z.object({
    seconds: z.number(),
    bpm: z.number().nullable(),
    phrases: z.array(z.number()),
    every: z.number(),
    energy: z.array(z.number()),
  }),
);

/** Music for a film: what there is to choose from, what was chosen, and the mix (ADR 0012). */
export class Sound {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}

  chosen(id: string): Chosen {
    const r = soundSchema.safeParse(
      readJson(join(this.flights.folder(id), 'studio', 'sound.json')) ?? {},
    );
    return r.success ? r.data : soundSchema.parse({});
  }
  brief(id: string): MusicBrief | null {
    const r = musicBriefSchema.safeParse(
      readJson(join(this.flights.folder(id), 'studio', 'music-brief.json')),
    );
    return r.success ? r.data : null;
  }
  keepBrief(id: string, brief: MusicBrief): void {
    writeWhole(
      join(this.flights.folder(id), 'studio', 'music-brief.json'),
      JSON.stringify(brief, null, 2),
    );
  }

  /** Names of the sounds in a folder. */
  audioIn(dir: string): string[] {
    return files(dir).filter((n) => MUSIC_FILE.test(n));
  }
  /** Everything in the flight's `music/`, whoever put it there: the app, the skill or the user. */
  tracks(id: string): Track[] {
    const home = join(this.flights.folder(id), 'music');
    const { terms } = this.chosen(id);
    const at = (f: string) => statSync(join(home, f)).mtimeMs;
    const composed = folders(join(home, 'samples')).flatMap((n): Track[] => {
      const dir = `samples/${n}`;
      const s = sampleFile.safeParse(readJson(join(home, dir, 'sample.json')));
      if (!s.success || !existsSync(join(home, dir, 'sample.wav'))) return [];
      return [
        {
          id: dir,
          kind: 'composed',
          title: MUSIC_STYLES[s.data.style as MusicStyle] ?? s.data.style,
          by: `${s.data.key}, ${Math.round(s.data.bpm)} beats a minute`,
          file: `music/${dir}/sample.wav`,
          at: at(`${dir}/sample.wav`),
          page: '',
          licence: 'own',
          credit: '',
        },
      ];
    });
    // The skill's own folder is `library/<track>`. The app gives each search a folder: `library/<n>/<track>`.
    const found = folders(join(home, 'library'))
      .flatMap((n) => [
        `library/${n}`,
        ...folders(join(home, 'library', n)).map((m) => `library/${n}/${m}`),
      ])
      .flatMap((dir): Track[] => {
        const m = foundFile.safeParse(readJson(join(home, dir, 'meta.json')));
        if (!m.success || !existsSync(join(home, dir, 'sample.wav'))) return [];
        return [
          {
            id: dir,
            kind: 'found',
            title: m.data.title || basename(dir),
            by: m.data.creator,
            file: `music/${dir}/sample.wav`,
            at: at(`${dir}/sample.wav`),
            page: webPage(m.data.landing),
            licence: m.data.licence,
            credit: m.data.licence === 'by' ? m.data.credit : '',
          },
        ];
      });
    const own = this.audioIn(join(home, 'own')).map((n): Track => {
      const id = `own/${n}`;
      const said = Object.hasOwn(terms, id) ? terms[id] : undefined;
      return {
        id,
        kind: 'own',
        title: n.slice(0, -extname(n).length),
        by: '',
        file: `music/${id}`,
        at: at(id),
        page: '',
        licence: said?.licence ?? null,
        credit: said?.credit ?? '',
      };
    });
    return [...own, ...found, ...composed].sort((a, b) => b.at - a.at);
  }
  view(id: string): SoundView {
    const v = this.flights.view(id);
    const tracks = this.tracks(id);
    const use = this.inUse(id, tracks).map((t) => t.id);
    const plan = this.musicPlan(id);
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    return {
      brief: this.brief(id),
      tracks,
      use,
      parts: musicParts(plan, use, film),
      starts: film.map((p) => ({ clip: p.id, at: p.from })),
      left: Object.fromEntries(
        Object.entries(use.length > 1 ? (plan?.left ?? {}) : {}).filter(([t]) => use.includes(t)),
      ),
      waiting: this.waiting(id).map((t) => t.id),
      level: this.chosen(id).level,
      missing: this.missing(),
    };
  }
  /** The tracks the film may have, in the order they were chosen: still there, and the user's to use. */
  private inUse(id: string, tracks = this.tracks(id)): Track[] {
    return this.chosen(id).use.flatMap(
      (u) => tracks.find((t) => t.id === u && t.licence !== null) ?? [],
    );
  }

  // Which of several tracks plays where ---------------------------------------------------------------
  private file(id: string, name: string): string {
    return join(this.flights.folder(id), 'studio', name);
  }
  musicPlan(id: string): MusicPlan | null {
    const r = musicPlanSchema.safeParse(readJson(this.file(id, 'music-plan.json')));
    return r.success ? r.data : null;
  }
  /** Tracks without a place. One alone needs none: it is there throughout. */
  waiting(id: string): Track[] {
    const use = this.inUse(id);
    const asked = this.musicPlan(id)?.asked ?? [];
    return use.length > 1 ? use.filter((t) => !asked.includes(t.id)) : [];
  }
  /** Whether Claude is to be asked by itself: once for each track, so that a failure is not paid for again. */
  begin(id: string): boolean {
    const path = this.file(id, 'music-asked.json');
    const before = z.array(z.string()).catch([]).parse(readJson(path));
    const now = this.waiting(id).map((t) => `${t.at} ${t.id}`);
    if (now.every((n) => before.includes(n))) return false;
    writeWhole(path, JSON.stringify([...new Set([...before, ...now])]));
    return true;
  }
  /** What there is to know of the tracks in use without listening. Each is measured once. */
  async hear(id: string, step: Step): Promise<{ track: Track; heard: HeardTrack }[]> {
    const path = this.file(id, 'music-heard.json');
    const known = heardSchema.catch({}).parse(readJson(path));
    const out: { track: Track; heard: HeardTrack; key: string }[] = [];
    const use = this.inUse(id);
    for (const [i, track] of use.entries()) {
      step.say(`Measuring track ${i + 1} of ${use.length}`, i / use.length);
      const key = `${track.at} ${track.id}`;
      const heard =
        known[key] ??
        (await hearTrack(this.config.tools, this.python(), this.whole(id, track), step));
      out.push({ track, heard, key });
    }
    writeWhole(path, JSON.stringify(Object.fromEntries(out.map((o) => [o.key, o.heard]))));
    return out;
  }
  private known(id: string): Record<string, HeardTrack> {
    return heardSchema.catch({}).parse(readJson(this.file(id, 'music-heard.json')));
  }
  /** Measures a track, unless that was done before. */
  private async measured(id: string, track: Track, step: Step): Promise<HeardTrack> {
    const known = this.known(id);
    const key = `${track.at} ${track.id}`;
    const before = known[key];
    if (before) return before;
    step.say('Measuring the music', null);
    const heard = await hearTrack(this.config.tools, this.python(), this.whole(id, track), step);
    writeWhole(this.file(id, 'music-heard.json'), JSON.stringify({ ...known, [key]: heard }));
    return heard;
  }
  /** The track a Short or the highlight has: the one that is heard at its place in the film. */
  private trackOf(v: FlightView, short: readonly Placed[], laid: Laid): Track | null {
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    const ids = laid.tracks.map((t) => t.id);
    const there = trackFor(musicParts(laid.plan, ids, film), film, short);
    return laid.tracks.find((t) => t.id === there) ?? laid.tracks[0] ?? null;
  }
  /** What the preview of a video plays of its music. */
  tune(v: FlightView, short: readonly Placed[]): Tune | null {
    const laid = this.plan(v.id);
    const track = laid && this.trackOf(v, short, laid);
    if (!track) return null;
    const heard = this.known(v.id)[`${track.at} ${track.id}`] ?? null;
    if (!heard && track.kind !== 'composed') return null;
    const file = relative(this.flights.folder(v.id), this.whole(v.id, track)).replaceAll('\\', '/');
    return { file, heard: track.kind === 'composed' ? null : heard };
  }
  /** Measures what a preview is going to play. Without it the preview is silent, which is no reason to fail. */
  async ready(v: FlightView, short: readonly Placed[], step: Step): Promise<void> {
    const laid = this.plan(v.id);
    const track = laid && this.trackOf(v, short, laid);
    if (!track || track.kind === 'composed') return;
    await this.measured(v.id, track, step).catch((e: unknown) => {
      if (step.signal.aborted) throw e;
    });
  }
  /** The file of the whole track: what is listened to on the page may be a part of it. */
  private whole(id: string, track: Track): string {
    const home = join(this.flights.folder(id), 'music', track.id);
    if (track.kind === 'own') return home;
    const name = files(home).find((n) => /^track\.\w+$/.test(n)) ?? 'sample.wav';
    return join(home, name);
  }
  keepPlan(id: string, score: Score, heard: ReadonlyMap<string, HeardTrack>): void {
    writeWhole(this.file(id, 'music-plan.json'), JSON.stringify(keepScore(score, heard), null, 2));
  }
  /** Another cut has other clips under the same names. */
  dropPlan(id: string): void {
    rmSync(this.file(id, 'music-plan.json'), { force: true });
  }

  missing(): string {
    if (!hasMusicSkill(this.config.tools.skills))
      return 'Your media skills are too old to make music. In Claude Code: /plugin update media@claude-skills';
    return this.config.musicPython ? '' : MUSIC_FIX;
  }
  private python(): Python {
    const missing = this.missing();
    const python = this.config.musicPython;
    if (missing || !python)
      throw new Refused(503, `Music needs one more thing on this PC. ${missing}`);
    return python;
  }

  /** `on` takes tracks into the film or out of it, and leaves the others as they are. */
  choose(
    id: string,
    o: {
      on?: Readonly<Record<string, boolean>> | undefined;
      level?: Chosen['level'] | undefined;
      terms?: Readonly<Record<string, Terms>> | undefined;
    },
  ): void {
    const s = this.chosen(id);
    const tracks = new Map(this.tracks(id).map((t) => [t.id, t]));
    for (const t of Object.keys(o.terms ?? {}))
      if (tracks.get(t)?.kind !== 'own')
        throw new Refused(404, 'That music is not there any more.');
    const terms = { ...s.terms, ...o.terms };
    const use = new Set(s.use.filter((t) => tracks.has(t)));
    for (const [t, on] of Object.entries(o.on ?? {})) {
      const track = tracks.get(t);
      if (!on) use.delete(t);
      else if (!track) throw new Refused(404, 'That music is not there any more.');
      else if (track.kind === 'own' && !Object.hasOwn(terms, t))
        throw new Refused(422, 'Say first where this music is from.');
      else use.add(t);
    }
    if (use.size > MAX_TRACKS)
      throw new Refused(422, `A film can have ${MAX_TRACKS} pieces of music. Take some out first.`);
    this.write(id, { use: [...use], level: o.level ?? s.level, terms });
  }
  private write(id: string, sound: Chosen): void {
    writeWhole(
      join(this.flights.folder(id), 'studio', 'sound.json'),
      JSON.stringify(sound, null, 2),
    );
  }

  /** Where the user drops files by hand. */
  ownFolder(id: string, kind: OwnFolder): string {
    // One of two names of ours, whatever was asked for.
    const own = join('music', kind === 'effects' ? 'effects' : 'own');
    mkdirSync(join(this.flights.folder(id), own), { recursive: true });
    // A folder that is a link may lead anywhere.
    return this.flights.file(id, own);
  }
  /** Takes in a file of the user's, whole or not at all, and never over another. */
  async add(id: string, name: string, from: Readable, kind: OwnFolder): Promise<string> {
    const clean = basename(name.replaceAll('\\', '/'))
      .replace(/[<>:"|?*\p{Cc}\s]+/gu, ' ')
      .replace(/^[\s.]+/, '')
      .trim();
    const ext = extname(clean).toLowerCase();
    if (!MUSIC_FILE.test(clean) || !clean.slice(0, -ext.length).trim())
      throw new Refused(422, 'That is not a sound file. Use MP3, M4A, WAV, FLAC, OGG or OPUS.');
    const dir = this.flights.folder(id);
    // Of an upload that the server did not live to end.
    for (const f of files(join(dir, 'studio')))
      if (/^upload-[\w-]+\.part$/.test(f) && !this.arriving.has(f))
        rmSync(join(dir, 'studio', f), { force: true });
    const partName = `upload-${randomUUID()}.part`;
    this.arriving.add(partName);
    const part = join(dir, 'studio', partName);
    let bytes = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        done(
          bytes > MAX_MUSIC_BYTES
            ? new Refused(
                413,
                'That file is larger than 300 MB. Use a shorter or a compressed one.',
              )
            : null,
          chunk,
        );
      },
    });
    try {
      await pipeline(from, count, createWriteStream(part));
      await this.hears(part);
      const home = this.ownFolder(id, kind);
      const base = clean.slice(0, -ext.length).trim().slice(0, 100);
      let to = `${base}${ext}`;
      for (let n = 2; existsSync(join(home, to)); n++) to = `${base} ${n}${ext}`;
      const target = resolve(home, to);
      if (!target.startsWith(home + sep)) throw new Refused(422, 'That file name can’t be used.');
      renameSync(part, target);
      return `${kind}/${to}`;
    } finally {
      this.arriving.delete(partName);
      rmSync(part, { force: true });
    }
  }
  private readonly arriving = new Set<string>();
  /** Where a file of the user's own is, by its id. Nothing else in the flight can be asked for this way. */
  ownFile(id: string, track: string): string {
    const kind = OWN_FOLDERS.find((k) => track.startsWith(`${k}/`));
    const name = track.slice((kind?.length ?? 0) + 1);
    if (!kind || !this.audioIn(join(this.flights.folder(id), 'music', kind)).includes(name))
      throw new Refused(404, 'That file is not there any more.');
    return this.flights.file(id, join('music', kind, name));
  }
  /** After a file of the user's is gone: another one of that name has to be chosen, and asked about, again. */
  forget(id: string, track: string): void {
    const s = this.chosen(id);
    if (!s.use.includes(track) && !Object.hasOwn(s.terms, track)) return;
    this.write(id, {
      ...s,
      use: s.use.filter((t) => t !== track),
      terms: Object.fromEntries(Object.entries(s.terms).filter(([of]) => of !== track)),
    });
  }
  private async hears(file: string): Promise<void> {
    const args = ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index'];
    const sound = await run(this.config.tools.ffprobe, [...args, '-of', 'csv=p=0', file]).catch(
      () => '',
    );
    if (!sound.trim()) throw new Refused(422, 'No sound could be read from that file.');
  }

  /** Composes samples in Claude's styles, or in contrasting ones. */
  async samples(id: string, step: Step): Promise<void> {
    const out = join(this.flights.folder(id), 'music', 'samples');
    const seeds = folders(out).map((n) => Number(/-s(\d+)$/.exec(n)?.[1] ?? 0));
    const styles = this.brief(id)?.styles ?? ['piano-strings', 'fingerstyle', 'soaring'];
    const python = this.python();
    await composeSamples(
      this.config.tools,
      python,
      out,
      [...new Set(styles)],
      Math.max(0, ...seeds) + 1,
      step,
    );
  }
  /** Looks for free music with the user's words. */
  async search(id: string, words: string, seconds: number, step: Step): Promise<void> {
    const home = join(this.flights.folder(id), 'music', 'library');
    const last = Math.max(0, ...folders(home).map((n) => (/^\d+$/.test(n) ? Number(n) : 0)));
    await searchMusic(
      this.config.tools,
      this.python(),
      join(home, String(last + 1)),
      words,
      seconds,
      step,
    );
  }

  private name(track: Track, brief: MusicBrief | null, more: string): string {
    const what = [track.id, track.at, track.licence, track.credit, more];
    if (track.kind === 'composed') what.push(JSON.stringify(brief));
    return createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
  }
  /** What is to be laid on the film as things are now; null for its own sound only. */
  plan(id: string): Laid | null {
    const { level, terms } = this.chosen(id);
    const tracks = this.inUse(id);
    const [first] = tracks;
    if (!first) return null;
    const brief = this.brief(id);
    const plan = tracks.length > 1 ? this.musicPlan(id) : null;
    const several = () =>
      createHash('sha256')
        .update(JSON.stringify([tracks.map((t) => this.name(t, brief, '')), plan?.parts, level]))
        .digest('hex')
        .slice(0, 16);
    return {
      ...{ tracks, level, terms, brief, plan },
      stamp: tracks.length > 1 ? several() : this.name(first, brief, level),
    };
  }
  /** Names what is laid on the film; empty when nothing is. */
  stamp(id: string): string {
    return this.plan(id)?.stamp ?? '';
  }
  /**
   * Lays music and effects on the finished picture. A render takes minutes and the user may choose again
   * meanwhile, so this goes by the plan it started with. Returns the credit the music asks for, and where it
   * ends too early.
   */
  async finish(
    v: FlightView,
    laid: Laid | null,
    picture: string,
    out: string,
    effects: readonly SoundCue[],
    step: Step,
  ): Promise<{ credit: string; musicEnds: number | null }> {
    if (!v.cut) throw new Refused(409, 'This flight has no cut any more.');
    const film = layout(v.cut, cameraOf(v.takes));
    const fitted = laid && (await this.fitted(v, film, laid, picture, false, step));
    await this.mix(v, film, fitted !== null, laid?.level ?? 'under', picture, out, effects, step);
    return { credit: fitted?.credit ?? '', musicEnds: fitted?.ends ?? null };
  }
  /**
   * Lays the music of the film under a Short: in front, at its strongest, and in one piece, as a join is heard
   * in so little time. Returns the credit it asks for.
   */
  async under(
    v: FlightView,
    short: readonly Placed[],
    laid: Laid,
    picture: string,
    out: string,
    step: Step,
  ): Promise<string> {
    const strong = laid.brief && {
      ...laid.brief,
      energy: [{ clip: short[0]?.id ?? '', level: 3 }],
      hits: [],
    };
    const track = this.trackOf(v, short, laid);
    const only = { ...laid, brief: strong, plan: null, tracks: track ? [track] : [] };
    const fitted = await this.fitted(v, short, only, picture, true, step);
    await this.mix(v, short, true, 'lead', picture, out, [], step);
    return fitted.credit;
  }
  private async mix(
    v: FlightView,
    film: readonly Placed[],
    music: boolean,
    level: Chosen['level'],
    picture: string,
    out: string,
    effects: readonly SoundCue[],
    step: Step,
  ): Promise<void> {
    const voices = joined(
      v.moments.filter((m) => m.kind === 'speech').flatMap((m) => onFilm(film, m.seg, m.t0, m.t1)),
    );
    const file = music ? join(v.folder, 'studio', 'music', 'music.wav') : null;
    await mixSound(
      this.config.tools,
      this.python(),
      picture,
      out,
      { music: file, level, voices, effects },
      step,
    );
  }
  /**
   * Brings the music to the length of a film, in studio/music. `whole`: in one piece and at its strongest, when it is
   * long enough.
   */
  private async fitted(
    v: FlightView,
    film: readonly Placed[],
    laid: Laid,
    picture: string,
    whole: boolean,
    step: Step,
  ): Promise<{ credit: string; ends: number | null }> {
    const { tracks, brief, plan } = laid;
    const seconds = await duration(this.config.tools, picture);
    const made = join(v.folder, 'studio', 'music');
    // Kept for the next mix: made again only when something about it changed.
    const at = whole ? inFront(film.map((p) => p.from.toFixed(3)).join()) : v.revision;
    const names = tracks.map((t) => this.name(t, brief, '')).join();
    const key = `${names} ${seconds.toFixed(3)} ${at}${plan ? ` ${JSON.stringify(plan.parts)}` : ''}`;
    const note = join(made, 'made.json');
    const before = z
      .object({ key: z.string(), ends: z.number().nullable().default(null) })
      .safeParse(readJson(note));
    if (before.success && before.data.key === key && existsSync(join(made, 'music.wav')))
      return { credit: creditOf(made), ends: before.data.ends };
    rmSync(made, { recursive: true, force: true });
    mkdirSync(made, { recursive: true });
    const [only] = tracks;
    let ends: number | null;
    if (tracks.length === 1 && only) {
      const one =
        whole && only.kind !== 'composed' && (await this.lasts(v, only)) > seconds
          ? { whole: true, start: strongest(await this.measured(v.id, only, step), seconds) }
          : {};
      await this.fitOne(v, only, laid, { film, seconds, out: made, ...one }, step);
      ends = await musicEnds(this.config.tools, made);
    } else ends = await this.fitSeveral(v, film, laid, seconds, made, step);
    writeWhole(note, JSON.stringify({ key, ends }));
    return { credit: creditOf(made), ends };
  }
  private async lasts(v: FlightView, track: Track): Promise<number> {
    const file = this.whole(v.id, track);
    if (!existsSync(file))
      throw new Refused(409, `“${track.title}” is not there any more. Choose other music.`);
    return duration(this.config.tools, file);
  }
  /** One track at the length it is needed for. */
  private async fitOne(
    v: FlightView,
    track: Track,
    { brief, terms }: Pick<Laid, 'brief' | 'terms'>,
    o: {
      readonly film: readonly Placed[];
      readonly seconds: number;
      readonly out: string;
      readonly whole?: boolean;
      readonly start?: number;
    },
    step: Step,
  ): Promise<void> {
    const t = this.config.tools;
    const python = this.python();
    const source = join(v.folder, 'music', track.id);
    if (!existsSync(source))
      throw new Refused(409, `“${track.title}” is not there any more. Choose other music.`);
    if (track.kind === 'composed') {
      const { bpm, meter } = sampleFile.parse(readJson(join(source, 'sample.json')));
      const tempo = { bpm, beats: meter[0] ?? 4 };
      await composeScore(
        t,
        python,
        source,
        o.out,
        scoreSpec(brief, o.film, o.seconds, tempo),
        step,
      );
      return;
    }
    const own = track.kind === 'own' ? (terms[track.id] ?? null) : null;
    if (track.kind === 'own' && !own) throw new Refused(422, 'Say first where this music is from.');
    const how = { seconds: o.seconds, terms: own, whole: o.whole ?? false, start: o.start ?? 0 };
    await fitTrack(t, python, source, o.out, how, step);
  }
  /**
   * Several tracks, one after the other. As the skill has it: each is one uncut stretch that goes out under the next,
   * and only the last keeps its own ending. One that is too short for its part and has nothing to repeat makes room
   * for the next, so that the music has no hole. Returns where the music ends too early.
   */
  private async fitSeveral(
    v: FlightView,
    film: readonly Placed[],
    laid: Laid,
    seconds: number,
    made: string,
    step: Step,
  ): Promise<number | null> {
    const parts = musicParts(
      laid.plan,
      laid.tracks.map((t) => t.id),
      film,
    );
    const pieces: MusicPiece[] = [];
    const credits = new Set<string>();
    /** Where the music before this ended too early. */
    let early: number | null = null;
    try {
      for (const [i, part] of parts.entries()) {
        const track = laid.tracks.find((t) => t.id === part.track);
        if (!track) {
          early = null;
          continue;
        }
        step.say(`Fitting music ${i + 1} of ${parts.length}`, i / parts.length);
        const last = i === parts.length - 1;
        const at: number = early ?? part.at;
        const long = (last ? seconds : Math.min(seconds, part.to + TAIL)) - at;
        const out = join(made, `part-${i}`);
        const spare = track.kind === 'composed' ? 0 : (await this.lasts(v, track)) - long;
        // The last one starts so that it ends with the film.
        const start = spare <= 0 ? 0 : last ? spare : Math.min(part.from, spare);
        const whole = spare > 0 && !last;
        const here = film
          .filter((p) => p.from >= at - 0.05 && p.from < at + long)
          .map((p) => ({ ...p, from: Math.max(0, p.from - at), to: p.to - at }));
        await this.fitOne(v, track, laid, { film: here, seconds: long, out, whole, start }, step);
        const ends = await musicEnds(this.config.tools, out);
        early = ends === null || at + ends > part.to - HOLE ? null : at + ends;
        const credit = creditOf(out);
        if (credit) credits.add(credit);
        pieces.push({
          ...{ file: join(out, 'music.wav'), at, seconds: long, gain: part.gain },
          in: start > 0 ? COME_IN : 0,
          // An uncut stretch was faded by the skill.
          out: last || whole ? 0 : TAIL,
        });
      }
      await joinMusic(this.config.tools, pieces, seconds, join(made, 'music.wav'), step);
    } finally {
      for (const i of parts.keys())
        rmSync(join(made, `part-${i}`), { recursive: true, force: true });
    }
    if (credits.size) writeWhole(join(made, 'credit.txt'), [...credits].join('\n'));
    return early;
  }
}
