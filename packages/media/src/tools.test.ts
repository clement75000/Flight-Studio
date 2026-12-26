import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { findFfmpeg } from './tools';

it('looks for a program once, and again when it is gone', () => {
  // The whole name: Windows may give the short one here, such as RUNNER~1.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'fs-path-')));
  const file = join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  writeFileSync(file, '', { mode: 0o755 });
  const path = process.env['PATH'] ?? '';
  const sep = process.platform === 'win32' ? ';' : ':';
  vi.stubEnv('FFMPEG', '');
  vi.stubEnv('LOCALAPPDATA', dir);
  try {
    vi.stubEnv('PATH', `${dir}${sep}${path}`);
    expect(findFfmpeg()?.toLowerCase()).toBe(file.toLowerCase());
    // Not searched for again: it would not be found this way.
    vi.stubEnv('PATH', path);
    expect(findFfmpeg()?.toLowerCase()).toBe(file.toLowerCase());
    rmSync(file);
    expect(findFfmpeg()?.toLowerCase()).not.toBe(file.toLowerCase());
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
