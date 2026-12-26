import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { settingsSchema, type Check, type Settings } from '@flight-studio/core';
import { moveFolders, readMoves, type Found } from '@flight-studio/sim';
import {
  findAudioPython,
  findClaude,
  findFfmpeg,
  findRemoteCockpit,
  findSkills,
  findSpeechModel,
  isRemoteCockpit,
  probeOf,
  type Tools,
} from '@flight-studio/media';
import { Refused } from './refused';

export function writeWhole(file: string, text: string): void {
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, text);
  renameSync(next, file);
}
export function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Where things are on this computer. Looked up again on demand, so a fresh install shows without a restart. */
export class Config {
  readonly data: string;
  readonly mock = process.env['FS_MOCK'] === '1';
  readonly key: string;
  private current: Settings;
  private found: { ffmpeg: string | null; skills: string | null; claude: string[] | null } | null =
    null;

  constructor(private readonly near: string) {
    this.data = resolve(
      process.env['FS_DATA'] ??
        join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share'), 'Flight-Studio'),
    );
    mkdirSync(this.data, { recursive: true });
    const saved = settingsSchema.safeParse(readJson(join(this.data, 'settings.json')) ?? {});
    this.current = saved.success ? saved.data : settingsSchema.parse({});
    if (!this.current.remoteCockpit && !this.mock)
      this.current = { ...this.current, remoteCockpit: findRemoteCockpit(near) };
    if (process.env['FS_LIBRARY'])
      this.current = { ...this.current, library: resolve(process.env['FS_LIBRARY']) };
    if (process.env['FS_ENCODER'] === 'libx264')
      this.current = { ...this.current, encoder: 'libx264' };
    const keyFile = join(this.data, 'key');
    if (!existsSync(keyFile))
      writeFileSync(keyFile, randomBytes(24).toString('hex'), { mode: 0o600 });
    this.key = readFileSync(keyFile, 'utf8').trim();
  }

  get settings(): Settings {
    return this.current;
  }
  save(change: unknown): Settings {
    const next = settingsSchema.safeParse({
      ...this.current,
      ...(typeof change === 'object' ? change : {}),
    });
    if (!next.success)
      throw new Refused(
        422,
        `This setting can't be used: ${next.error.issues[0]?.path.join('.') ?? ''}`,
      );
    if (next.data.library) {
      const dir = resolve(next.data.library);
      try {
        mkdirSync(dir, { recursive: true });
      } catch {
        throw new Refused(422, `The folder ${dir} can't be made.`);
      }
      next.data.library = dir;
    }
    this.current = next.data;
    writeWhole(join(this.data, 'settings.json'), JSON.stringify(this.current, null, 2));
    return this.current;
  }

  /** The studio's scripts encode on the graphics card, so a flight could be recorded but never edited without one. */
  private get card(): boolean {
    const { ffmpeg } = this.look();
    if (this.mock || !ffmpeg) return true;
    return (this.encodes ??=
      spawnSync(
        ffmpeg,
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=size=640x360:rate=30',
          '-frames:v',
          '3',
          '-c:v',
          'h264_nvenc',
          '-f',
          'null',
          '-',
        ],
        { windowsHide: true, timeout: 15_000 },
      ).status === 0);
  }
  private encodes: boolean | null = null;

  private look() {
    return (this.found ??= {
      ffmpeg: findFfmpeg(),
      skills: findSkills(this.near),
      claude: findClaude(),
    });
  }
  private installed: Map<string, Found> | null = null;
  /** Shot Director's camera moves, as installed in the simulator. */
  get moves(): Map<string, Found> {
    return (this.installed ??= readMoves(moveFolders()));
  }
  refresh(): void {
    this.found = null;
    this.installed = null;
  }
  /** The command that starts Claude Code, or null when it is not installed. */
  get claudeFound(): string[] | null {
    return this.look().claude;
  }
  get claude(): string[] {
    const c = this.look().claude;
    if (!c)
      throw new Refused(
        503,
        'Claude Code was not found. Install it, or its VS Code extension, and sign in.',
      );
    return c;
  }
  get tools(): Tools {
    const { ffmpeg, skills } = this.look();
    if (!ffmpeg)
      throw new Refused(
        503,
        'ffmpeg was not found. Install it with: winget install --id Gyan.FFmpeg -e',
      );
    if (!skills)
      throw new Refused(
        503,
        'The media skills were not found. In Claude Code: /plugin install media@claude-skills',
      );
    return { ffmpeg, ffprobe: probeOf(ffmpeg), skills, encoder: this.current.encoder };
  }
  get python(): string | null {
    return findAudioPython(this.data, this.current.remoteCockpit);
  }
  get speechModel(): string | null {
    return this.mock ? null : findSpeechModel(this.data, this.current.remoteCockpit);
  }
  get library(): string {
    if (!this.current.library) throw new Refused(409, 'Choose a folder for your flights first.');
    return this.current.library;
  }
  /** Whether the flights folder can be used. One that was deleted is made again; a disk that is gone can't be. */
  get libraryThere(): boolean {
    const dir = this.current.library;
    if (!dir) return false;
    try {
      mkdirSync(dir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }
  private libraryCheck(): Check {
    const dir = this.current.library;
    const name = 'Flights folder';
    if (!dir)
      return {
        id: 'library',
        name,
        state: 'bad',
        text: 'Not chosen yet',
        fix: 'Choose a folder on a disk with room: a two-hour flight takes about 15 GB.',
      };
    return this.libraryThere
      ? { id: 'library', name, state: 'ok', text: dir }
      : {
          id: 'library',
          name,
          state: 'bad',
          text: `${dir} can’t be opened`,
          fix: 'Connect the disk it is on, or choose another folder under Settings.',
        };
  }

  checks(): Check[] {
    const { ffmpeg, skills, claude } = this.look();
    const rc = isRemoteCockpit(this.current.remoteCockpit);
    const sound = this.mock || this.python !== null;
    return [
      this.libraryCheck(),
      {
        id: 'ffmpeg',
        name: 'ffmpeg',
        state: ffmpeg ? 'ok' : 'bad',
        text: ffmpeg ?? 'Not found',
        ...(ffmpeg ? {} : { fix: 'winget install --id Gyan.FFmpeg -e' }),
      },
      {
        id: 'card',
        name: 'Graphics card',
        state: this.card ? 'ok' : 'bad',
        text: this.card ? 'Encodes video' : 'Can’t encode video',
        ...(this.card
          ? {}
          : {
              fix: 'The studio needs an NVIDIA card with a recent driver, to record and to edit.',
            }),
      },
      {
        id: 'skills',
        name: 'Media skills',
        state: skills ? 'ok' : 'bad',
        text: skills ?? 'Not found',
        ...(skills ? {} : { fix: '/plugin install media@claude-skills' }),
      },
      {
        id: 'claude',
        name: 'Claude Code',
        state: claude ? 'ok' : 'warn',
        text: claude
          ? (claude.at(-1) ?? '')
          : 'Not found: recording and editing by hand still work',
        ...(claude ? {} : { fix: 'Install Claude Code or its VS Code extension, and sign in.' }),
      },
      {
        id: 'sound',
        name: 'Sound recorder',
        state: sound ? 'ok' : 'warn',
        text: sound ? 'Ready' : 'Not set up: flights would be silent',
        ...(sound
          ? {}
          : {
              fix: `python -m venv "${join(this.data, 'audio-venv')}" ; & "${join(this.data, 'audio-venv', 'Scripts', 'python')}" -m pip install pyaudiowpatch`,
            }),
      },
      {
        id: 'camera',
        name: 'Shot Director',
        state: this.moves.size ? 'ok' : 'warn',
        text: this.moves.size
          ? `${this.moves.size} camera moves`
          : 'Not found: the camera stays yours to move',
        ...(this.moves.size
          ? {}
          : { fix: 'Install the Shot Director add-on in the simulator’s Community folder.' }),
      },
      {
        id: 'remote-cockpit',
        name: 'Remote Cockpit',
        state: rc ? 'ok' : 'warn',
        text: rc ? this.current.remoteCockpit : 'Not found: you can still record the game alone',
        ...(rc
          ? {}
          : { fix: 'Give the folder of a Remote-Cockpit checkout where pnpm install was run.' }),
      },
    ];
  }
}
