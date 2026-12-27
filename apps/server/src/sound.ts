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
import { basename, extname, join, resolve, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import {
  cameraOf,
  joined,
  layout,
  MAX_MUSIC_BYTES,
  MUSIC_FILE,
  MUSIC_STYLES,
  musicBriefSchema,
  onFilm,
  scoreSpec,
  soundSchema,
  type FlightView,
  type MusicBrief,
  type MusicStyle,
  type Placed,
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
  mixSound,
  musicEnds,
  run,
  searchMusic,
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
  readonly track: Track;
  readonly level: Chosen['level'];
  readonly terms: Terms | null;
  readonly brief: MusicBrief | null;
  /** Names all of it, so a film made before a change is known. */
  readonly stamp: string;
}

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
    const s = this.chosen(id);
    const tracks = this.tracks(id);
    return {
      brief: this.brief(id),
      tracks,
      music: tracks.some((t) => t.id === s.music) ? s.music : null,
      level: s.level,
      missing: this.missing(),
    };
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

  choose(
    id: string,
    o: {
      music?: string | null | undefined;
      level?: Chosen['level'] | undefined;
      terms?: Terms | undefined;
    },
  ): void {
    const s = this.chosen(id);
    const next = { ...s, level: o.level ?? s.level };
    if (o.music !== undefined) {
      const track = this.tracks(id).find((t) => t.id === o.music);
      if (o.music !== null && !track) throw new Refused(404, 'That music is not there any more.');
      if (track?.kind === 'own') {
        const terms = o.terms ?? (Object.hasOwn(s.terms, track.id) ? s.terms[track.id] : undefined);
        if (!terms) throw new Refused(422, 'Say first where this music is from.');
        next.terms = { ...s.terms, [track.id]: terms };
      }
      next.music = o.music;
    }
    writeWhole(
      join(this.flights.folder(id), 'studio', 'sound.json'),
      JSON.stringify(next, null, 2),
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
    const { music, level, terms } = this.chosen(id);
    const track = music === null ? undefined : this.tracks(id).find((t) => t.id === music);
    if (!track) return null;
    const brief = this.brief(id);
    return {
      track,
      level,
      terms: Object.hasOwn(terms, track.id) ? (terms[track.id] ?? null) : null,
      brief,
      stamp: this.name(track, brief, level),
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
    const fitted = await this.fitted(v, short, { ...laid, brief: strong }, picture, true, step);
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
  /** Brings the music to the length of a film, in studio/music. `whole`: in one piece, when it is long enough. */
  private async fitted(
    v: FlightView,
    film: readonly Placed[],
    { track, terms, brief }: Laid,
    picture: string,
    whole: boolean,
    step: Step,
  ): Promise<{ credit: string; ends: number | null }> {
    const t = this.config.tools;
    const python = this.python();
    const seconds = await duration(t, picture);
    const made = join(v.folder, 'studio', 'music');
    // Kept for the next mix: made again only when something about it changed.
    const at = whole ? film.map((p) => p.from.toFixed(3)).join() : v.revision;
    const key = `${this.name(track, brief, '')} ${seconds.toFixed(3)} ${at}`;
    const note = join(made, 'made.json');
    const before = z.object({ key: z.string() }).safeParse(readJson(note));
    if (!before.success || before.data.key !== key || !existsSync(join(made, 'music.wav'))) {
      const source = join(v.folder, 'music', track.id);
      if (!existsSync(source))
        throw new Refused(409, `“${track.title}” is not there any more. Choose other music.`);
      rmSync(made, { recursive: true, force: true });
      mkdirSync(made, { recursive: true });
      if (track.kind === 'composed') {
        const { bpm, meter } = sampleFile.parse(readJson(join(source, 'sample.json')));
        const tempo = { bpm, beats: meter[0] ?? 4 };
        await composeScore(t, python, source, made, scoreSpec(brief, film, seconds, tempo), step);
      } else {
        if (track.kind === 'own' && !terms)
          throw new Refused(422, 'Say first where this music is from.');
        const own = track.kind === 'own' ? terms : null;
        const one = whole && (await duration(t, join(v.folder, track.file))) > seconds;
        await fitTrack(t, python, source, made, { seconds, terms: own, whole: one }, step);
      }
      writeWhole(note, JSON.stringify({ key }));
    }
    return { credit: creditOf(made), ends: await musicEnds(t, made) };
  }
}
