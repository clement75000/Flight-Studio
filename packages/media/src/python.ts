import { existsSync, readdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Step } from './prepare';
import { Failed, run } from './run';
import { winget } from './winget';

/** Each part has a Python folder of its own in the app's data, so that one can't break another. */
export type PythonPart = 'sound' | 'music';
const PARTS: Record<PythonPart, { folder: string; packages: string[]; modules: string[] }> = {
  sound: { folder: 'audio-venv', packages: ['pyaudiowpatch'], modules: ['pyaudiowpatch'] },
  music: { folder: 'music-venv', packages: ['numpy', 'edge-tts'], modules: ['numpy', 'edge_tts'] },
};
const NO_PYTHON =
  'Python was not found on this PC. Install it with: winget install --id Python.Python.3.13 -e';

const windows = process.platform === 'win32';
/** The Pythons to try. One that was just installed is not on the PATH of an app that was already running. */
function pythons(): string[][] {
  if (!windows) return [['python3'], ['python']];
  const homes = [
    join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Python'),
    process.env['ProgramFiles'] ?? 'C:\\Program Files',
  ];
  const installed = homes
    .filter((d) => existsSync(d))
    .flatMap((d) =>
      readdirSync(d)
        .filter((n) => /^Python3\d+$/.test(n))
        .map((n) => join(d, n, 'python.exe')),
    )
    .filter((p) => existsSync(p));
  return [['python'], ['py', '-3'], ...installed.map((p) => [p])];
}

const OFFLINE =
  /connection broken|ConnectionError|getaddrinfo|Max retries|timed out|ProxyError|SSLError/i;
const NONE = /No matching distribution found for ([\w.-]+)/;
/** What went wrong while Python set something up, in words for the user. `said` is all it printed. */
export function setupTrouble(said: string): string {
  if (/application control|blocked by (your|group) /i.test(said))
    return 'Windows blocked a file of these packages (Smart App Control, or a rule of your organisation). They can’t be used on this PC while it does.';
  if (/No space left|not enough space|Errno 28|WinError 112/i.test(said))
    return 'The disk is full. Free some space on the disk Windows is on, then try again.';
  if (OFFLINE.test(said))
    return 'The packages could not be downloaded. Check your internet connection, then try again.';
  const none = NONE.exec(said)?.[1];
  if (none)
    return `There is no ${none} for the Python on this PC yet. Install another one with: winget install --id Python.Python.3.13 -e`;
  const last = said.split('\n').filter((l) => l.trim() && !l.startsWith('[notice]'));
  return `It could not be set up. Python said: ${last.slice(-3).join('\n') || 'nothing'}`;
}

/**
 * Makes the Python of one part, with its packages. It is made beside its place and put there only when its packages
 * load, so what is cut short is never taken for ready.
 */
export async function setUpPython(
  data: string,
  id: PythonPart,
  step: Step,
  start: typeof run = run,
): Promise<void> {
  const { folder, packages, modules } = PARTS[id];
  const place = join(data, folder);
  const made = `${place}.new`;
  const { signal } = step;
  const said: string[] = [];
  const onLine = (line: string) => {
    said.push(line);
    const name = /^Collecting ([\w-]+)/.exec(line)?.[1];
    if (name) step.say(`Downloading ${name}`, null);
    else if (line.startsWith('Installing collected')) step.say('Installing', null);
  };
  step.say('Looking for Python', null);
  let found = await findPythons(start, signal);
  if (!found.length && windows) {
    step.say('Installing Python', null);
    await winget('python', signal, start);
    found = await findPythons(start, signal);
  }
  if (!found.length) throw new Failed(NO_PYTHON);
  const clear = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 5 });
  const make = async ([program = '', ...first]: string[]) => {
    await clear(made);
    step.say('Making a place for it', null);
    // -I: neither the user's Python settings nor a file in the current folder has a say.
    await start(program, [...first, '-I', '-m', 'venv', made], { signal, onLine });
    const own = join(made, ...(windows ? ['Scripts', 'python.exe'] : ['bin', 'python']));
    const pip = ['-I', '-m', 'pip', 'install', '--no-input', '--disable-pip-version-check'];
    // Ready-made packages only: building one needs a compiler.
    await start(own, [...pip, '--only-binary', ':all:', ...packages], { signal, onLine });
    step.say('Checking that it works', null);
    await start(own, ['-I', '-c', `import ${modules.join(', ')}`], { signal, onLine });
    await clear(place);
    await settle(made, place);
  };
  try {
    for (const [i, python] of found.entries())
      try {
        said.length = 0;
        await make(python);
        return;
      } catch (e) {
        if (signal.aborted) throw e;
        // What could not start printed nothing: its error says why.
        const all = [...said, e instanceof Error ? e.message : ''].join('\n');
        // Another Python on this PC may be one that the packages are made for.
        if (i < found.length - 1 && !OFFLINE.test(all) && NONE.test(all)) continue;
        throw new Failed(setupTrouble(all));
      }
  } finally {
    // One that is still held is cleared the next time.
    await clear(made).catch(() => {});
  }
}

/** Every Python here that can be used, each one once. */
async function findPythons(start: typeof run, signal: AbortSignal): Promise<string[][]> {
  const fits =
    'import sys, venv, ensurepip; print(sys.base_prefix); sys.exit(sys.version_info < (3, 10) or sys.maxsize < 2**32)';
  const found = new Map<string, string[]>();
  for (const p of pythons())
    try {
      const home = await start(p[0] ?? '', [...p.slice(1), '-I', '-c', fits], { signal });
      if (!found.has(home)) found.set(home, p);
    } catch (e) {
      // The Microsoft Store's stand-in for Python, one that is too old, or none.
      if (signal.aborted) throw e;
    }
  return [...found.values()];
}

/** A virus scanner may still be reading the new files. */
async function settle(from: string, to: string): Promise<void> {
  for (let tries = 10; ; tries--)
    try {
      await rename(from, to);
      return;
    } catch (e) {
      if (!tries) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
}
