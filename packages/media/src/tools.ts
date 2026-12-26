import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const windows = process.platform === 'win32';
const list = (d: string): string[] => {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
};
const newest = (paths: string[]) =>
  paths.filter((p) => existsSync(p)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ??
  null;

/** Asked for again and again while a page is open, and each search stops the server until it is done. */
const known = new Map<string, string>();
function onPath(name: string): string | null {
  const before = known.get(name);
  if (before && existsSync(before)) return before;
  known.delete(name);
  try {
    const found =
      execFileSync(windows ? 'where' : 'which', [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .split(/\r?\n/)[0]
        ?.trim() || null;
    if (found) known.set(name, found);
    return found;
  } catch {
    return null;
  }
}

/** ffmpeg on PATH, or where winget puts it even when PATH was not refreshed. */
export function findFfmpeg(): string | null {
  if (process.env['FFMPEG']) return process.env['FFMPEG'];
  const found = onPath('ffmpeg');
  if (found) return found;
  const pkgs = join(process.env['LOCALAPPDATA'] ?? '', 'Microsoft', 'WinGet', 'Packages');
  return newest(
    list(pkgs)
      .filter((d) => d.startsWith('Gyan.FFmpeg'))
      .flatMap((d) => list(join(pkgs, d)).map((b) => join(pkgs, d, b, 'bin', 'ffmpeg.exe'))),
  );
}
export const probeOf = (ffmpeg: string): string =>
  join(dirname(ffmpeg), windows ? 'ffprobe.exe' : 'ffprobe');

/** The `skills` folder of the media plugin: Claude Code's copy, else a Claude-Skills checkout near the app. */
export function findSkills(near: string): string | null {
  const ok = (d: string) =>
    existsSync(join(d, 'studio', 'scripts', 'edit.mjs')) &&
    existsSync(join(d, 'sim-session', 'scripts', 'check-take.mjs'));
  const given = process.env['FS_SKILLS'];
  if (given) return ok(given) ? resolve(given) : null;
  const cache = join(
    process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'),
    'plugins',
    'cache',
    'claude-skills',
    'media',
  );
  const cached = newest(
    list(cache)
      .map((v) => join(cache, v, 'skills'))
      .filter(ok),
  );
  if (cached) return cached;
  for (let d = resolve(near); ; d = dirname(d)) {
    const c = join(d, 'Claude-Skills', 'plugins', 'media', 'skills');
    if (ok(c)) return c;
    if (dirname(d) === d) return null;
  }
}

/** Claude Code: the command, else the copy inside an editor's extension, which shares its sign-in. */
export function findClaude(): string[] | null {
  const given = process.env['FS_CLAUDE'];
  if (given) return given.endsWith('.mjs') ? [process.execPath, given] : [given];
  const command = onPath('claude');
  if (command && !/\.(cmd|ps1|bat)$/i.test(command) && (!windows || /\.exe$/i.test(command)))
    return [command];
  if (windows) {
    const npm = join(
      process.env['APPDATA'] ?? '',
      'npm',
      'node_modules',
      '@anthropic-ai',
      'claude-code',
      'bin',
      'claude.exe',
    );
    if (existsSync(npm)) return [npm];
  }
  const version = (n: string) =>
    (/claude-code-([\d.]+)/.exec(n)?.[1] ?? '0').split('.').map(Number);
  const copies = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf']
    .flatMap((e) => {
      const dir = join(homedir(), e, 'extensions');
      return list(dir)
        .filter((n) => n.startsWith('anthropic.claude-code-'))
        .map((n) => ({
          v: version(n),
          path: join(dir, n, 'resources', 'native-binary', windows ? 'claude.exe' : 'claude'),
        }));
    })
    .filter((c) => existsSync(c.path));
  copies.sort((a, b) => {
    for (let i = 0; i < 4; i++) {
      const d = (b.v[i] ?? 0) - (a.v[i] ?? 0);
      if (d) return d;
    }
    return 0;
  });
  return copies[0] ? [copies[0].path] : null;
}

/** A Python that can record the sound card (PyAudioWPatch), in one of the places it is set up. */
export function findAudioPython(dataDir: string, remoteCockpit: string): string | null {
  const tail = windows ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const candidates = [
    join(dataDir, 'audio-venv'),
    ...(remoteCockpit ? [join(remoteCockpit, '.data', 'sim-sessions', 'audio-venv')] : []),
  ];
  return candidates.map((c) => join(c, ...tail)).find((p) => existsSync(p)) ?? null;
}

/** A Remote Cockpit checkout that can record its app: the skill loads Playwright from it. */
export const isRemoteCockpit = (dir: string): boolean =>
  Boolean(dir) && existsSync(join(dir, 'apps', 'web', 'node_modules', '@playwright', 'test'));
export function findRemoteCockpit(near: string): string {
  for (let d = resolve(near); ; d = dirname(d)) {
    if (isRemoteCockpit(join(d, 'Remote-Cockpit'))) return join(d, 'Remote-Cockpit');
    if (dirname(d) === d) return '';
  }
}

export function findSpeechModel(dataDir: string, remoteCockpit: string): string | null {
  const name = 'ggml-base.en.bin';
  return (
    [
      join(dataDir, 'models', name),
      ...(remoteCockpit ? [join(remoteCockpit, 'out', 'media', 'models', name)] : []),
    ].find((p) => existsSync(p)) ?? null
  );
}
