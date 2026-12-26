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
  run,
  searchMusic,
  type Python,
  type SoundCue,
  type Step,
} from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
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
    return this.config.musicPython ? '' : this.config.musicFix;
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

  private name(id: string, track: Track, more: string): string {
    const what = [track.id, track.at, track.licence, track.credit, more];
    if (track.kind === 'composed') what.push(JSON.stringify(this.brief(id)));
    return createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
  }
  /** Names what is laid on the film, so a film made before a change is known; empty when nothing is. */
  stamp(id: string): string {
    const s = this.chosen(id);
    if (s.music === null) return '';
    const track = this.tracks(id).find((t) => t.id === s.music);
    return track ? this.name(id, track, s.level) : '';
  }
  /** Lays the chosen music and the effects on the finished picture. Returns the credit the music asks for. */
  async finish(
    v: FlightView,
    picture: string,
    out: string,
    effects: readonly SoundCue[],
    step: Step,
  ): Promise<string> {
    const s = this.chosen(v.id);
    const fitted = this.stamp(v.id) ? await this.fitted(v, picture, step) : null;
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    const voices = joined(
      v.moments.filter((m) => m.kind === 'speech').flatMap((m) => onFilm(film, m.seg, m.t0, m.t1)),
    );
    await mixSound(
      this.config.tools,
      this.python(),
      picture,
      out,
      { music: fitted && join(fitted, 'music.wav'), level: s.level, voices, effects },
      step,
    );
    return fitted ? creditOf(fitted) : '';
  }
  /** The chosen music at the length of the film: the folder it is in. */
  private async fitted(v: FlightView, picture: string, step: Step): Promise<string> {
    const s = this.chosen(v.id);
    const track = this.tracks(v.id).find((t) => t.id === s.music);
    if (!track || !v.cut) throw new Refused(409, 'The music of this film is not there any more.');
    const t = this.config.tools;
    const python = this.python();
    const seconds = await duration(t, picture);
    const film = layout(v.cut, cameraOf(v.takes));
    const made = join(v.folder, 'studio', 'music');
    // One film, one track: made again only when something about it changed.
    const key = `${this.name(v.id, track, '')} ${seconds.toFixed(3)} ${v.revision}`;
    const note = join(made, 'made.json');
    const before = z.object({ key: z.string() }).safeParse(readJson(note));
    if (!before.success || before.data.key !== key || !existsSync(join(made, 'music.wav'))) {
      rmSync(made, { recursive: true, force: true });
      mkdirSync(made, { recursive: true });
      const source = join(v.folder, 'music', track.id);
      if (track.kind === 'composed') {
        const { bpm, meter } = sampleFile.parse(readJson(join(source, 'sample.json')));
        const tempo = { bpm, beats: meter[0] ?? 4 };
        await composeScore(
          t,
          python,
          source,
          made,
          scoreSpec(this.brief(v.id), film, seconds, tempo),
          step,
        );
      } else {
        const terms = track.kind === 'own' ? (s.terms[track.id] ?? null) : null;
        if (track.kind === 'own' && !terms)
          throw new Refused(422, 'Say first where this music is from.');
        await fitTrack(t, python, source, made, seconds, terms, step);
      }
      writeWhole(note, JSON.stringify({ key }));
    }
    return made;
  }
}
