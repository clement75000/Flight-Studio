import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setUpPython, setupTrouble } from './python';
import { Failed, type run } from './run';

let data = '';
beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), 'fs-python-'));
});
afterEach(() => {
  rmSync(data, { recursive: true, force: true });
});

/** Python and pip, as far as they are used here. `fails` names the step that goes wrong, and what it prints. */
function pretend(fails: Partial<Record<'find' | 'venv' | 'pip' | 'import', string>> = {}) {
  const asked: string[] = [];
  const start: typeof run = (_command, args, o) => {
    const line = args.join(' ');
    asked.push(line);
    const step = line.includes('ensurepip')
      ? 'find'
      : line.includes('-m venv')
        ? 'venv'
        : line.includes('-m pip')
          ? 'pip'
          : 'import';
    const wrong = fails[step];
    if (wrong) {
      for (const l of wrong.split('\n')) o?.onLine?.(l);
      return Promise.reject(new Failed('It ended with code 1'));
    }
    if (step === 'venv') {
      mkdirSync(args.at(-1) ?? '');
      writeFileSync(join(args.at(-1) ?? '', 'pyvenv.cfg'), '');
    }
    if (step === 'pip')
      for (const l of ['Collecting numpy', 'Installing collected packages: numpy']) o?.onLine?.(l);
    return Promise.resolve('');
  };
  return { asked, start };
}
function listen(stop = new AbortController()) {
  const heard: string[] = [];
  return { heard, stop, step: { signal: stop.signal, say: (t: string) => void heard.push(t) } };
}

it('puts a part in its place when its packages load, and says how far it is', async () => {
  const { asked, start } = pretend();
  const { heard, step } = listen();
  // What an earlier attempt left there is replaced.
  mkdirSync(join(data, 'music-venv', 'half'), { recursive: true });
  await setUpPython(data, 'music', step, start);
  expect(readdirSync(data)).toEqual(['music-venv']);
  expect(readdirSync(join(data, 'music-venv'))).toEqual(['pyvenv.cfg']);
  expect(heard).toContain('Downloading numpy');
  expect(asked.at(-2)).toMatch(/--only-binary :all: numpy edge-tts$/);
  expect(asked.at(-1)).toBe('-I -c import numpy, edge_tts');
});

it('leaves what was there alone when it fails, and nothing half made', async () => {
  mkdirSync(join(data, 'audio-venv', 'mine'), { recursive: true });
  for (const [fails, words] of [
    [{ venv: 'Error: [Errno 28] No space left on device' }, /disk is full/],
    [{ pip: 'ERROR: No matching distribution found for pyaudiowpatch' }, /no pyaudiowpatch for/],
    [{ import: 'ImportError: An Application Control policy has blocked this file.' }, /blocked/],
  ] as const) {
    await expect(setUpPython(data, 'sound', listen().step, pretend(fails).start)).rejects.toThrow(
      words,
    );
    expect(readdirSync(data)).toEqual(['audio-venv']);
    expect(existsSync(join(data, 'audio-venv', 'mine'))).toBe(true);
  }
});

it('says how to get Python when there is none', async () => {
  const { start } = pretend({ find: 'Python was not found; run without arguments to install' });
  await expect(setUpPython(data, 'music', listen().step, start)).rejects.toThrow(/winget install/);
});

it.runIf(process.platform === 'win32')('installs Python first when there is none', async () => {
  const { start } = pretend();
  const { heard, step } = listen();
  let there = false;
  const none: typeof run = (command, args, o) => {
    if (command === 'winget') {
      expect(args).toContain('Python.Python.3.13');
      there = true;
      return Promise.resolve('');
    }
    return there ? start(command, args, o) : Promise.reject(new Failed('not found'));
  };
  await setUpPython(data, 'music', step, none);
  expect(heard).toContain('Installing Python');
  expect(readdirSync(data)).toEqual(['music-venv']);
});

it('tries the next Python when the packages are not made for the first', async () => {
  const { asked, start } = pretend();
  let pips = 0;
  let homes = 0;
  const picky: typeof run = async (command, args, o) => {
    if (args.includes('pip') && !pips++) {
      o?.onLine?.('ERROR: No matching distribution found for numpy');
      throw new Failed('It ended with code 1');
    }
    await start(command, args, o);
    return args.join(' ').includes('ensurepip') ? `home ${homes++}` : '';
  };
  await setUpPython(data, 'music', listen().step, picky);
  expect(asked.filter((a) => a.includes('-m venv'))).toHaveLength(2);
  expect(readdirSync(data)).toEqual(['music-venv']);
});

it('stops when asked, without a word about Python', async () => {
  const { step, stop } = listen();
  const start: typeof run = (_c, args) => {
    if (!args.includes('pip')) return Promise.resolve('');
    stop.abort();
    return Promise.reject(new Failed('Stopped'));
  };
  await expect(setUpPython(data, 'music', step, start)).rejects.toThrow('Stopped');
  expect(readdirSync(data)).toEqual([]);
});

it('tells a lost connection from a package that does not exist', () => {
  const offline = `WARNING: Retrying (Retry(total=0)) after connection broken by 'NewConnectionError("[Errno 11001] getaddrinfo failed")'
ERROR: No matching distribution found for numpy`;
  expect(setupTrouble(offline)).toMatch(/internet connection/);
  expect(setupTrouble('ERROR: something new\n[notice] A new release of pip')).toBe(
    'It could not be set up. Python said: ERROR: something new',
  );
});
