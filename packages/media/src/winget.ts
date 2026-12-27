import { Failed, type run } from './run';

/** The programs for the whole PC that the app may install, by their names at winget. */
const PROGRAMS = {
  ffmpeg: { name: 'ffmpeg', id: 'Gyan.FFmpeg', more: [] },
  // For this user only, so Windows does not ask for an administrator.
  python: { name: 'Python', id: 'Python.Python.3.13', more: ['--scope', 'user'] },
} as const;

/** Installs a program with Windows' own package manager. The caller checks that it is there afterwards. */
export async function winget(
  what: keyof typeof PROGRAMS,
  signal: AbortSignal,
  start: typeof run,
): Promise<void> {
  const { name, id, more } = PROGRAMS[what];
  const args = ['install', '--id', id, '--exact', '--source', 'winget', ...more];
  const quiet = [
    '--silent',
    '--disable-interactivity',
    '--accept-package-agreements',
    '--accept-source-agreements',
  ];
  try {
    await start('winget', [...args, ...quiet], { signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Failed(
      `${name} could not be installed. Windows said: ${e instanceof Error ? e.message : String(e)}\nTo install it by hand: winget install --id ${id} -e`,
    );
  }
}
