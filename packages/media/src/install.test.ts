import { expect, it } from 'vitest';
import { install } from './install';
import { Failed, type run } from './run';

const step = (signal = new AbortController().signal) => ({ signal, say: () => {} });
/** Runs nothing. `fails` says which command goes wrong, and with what words. */
function pretend(fails: (line: string) => string | undefined = () => undefined) {
  const asked: string[] = [];
  const start: typeof run = (command, args) => {
    const line = [command, ...args].join(' ');
    asked.push(line);
    const wrong = fails(line);
    return wrong ? Promise.reject(new Failed(wrong)) : Promise.resolve('');
  };
  return { asked, start };
}
const o = { data: 'nowhere', claude: ['node', 'claude.mjs'], step: step() };

it('installs ffmpeg with winget, by its exact name and without questions', async () => {
  const { asked, start } = pretend();
  await install('ffmpeg', o, start);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatch(/^winget install --id Gyan\.FFmpeg --exact --source winget /);
  expect(asked[0]).toContain('--disable-interactivity');
  const { start: broken } = pretend(() => 'No network');
  await expect(install('ffmpeg', o, broken)).rejects.toThrow(/No network\nTo install it by hand/);
});

it('installs the media skills with Claude Code, also when it knows their marketplace', async () => {
  const { asked, start } = pretend((l) =>
    l.includes('marketplace') ? 'Already there' : undefined,
  );
  await install('skills', o, start);
  expect(asked).toEqual([
    'node claude.mjs plugin marketplace add clement75000/Claude-Skills',
    'node claude.mjs plugin install media@claude-skills',
  ]);
});

it('says why the skills could not be installed, from the step that went wrong first', async () => {
  const { start } = pretend((l) => (l.includes('marketplace') ? 'git was not found' : 'Unknown'));
  await expect(install('skills', o, start)).rejects.toThrow(/git was not found/);
  await expect(install('skills', { ...o, claude: null }, start)).rejects.toThrow(
    /Install Claude Code first/,
  );
});

it('stops when asked, without calling it a failure of Windows', async () => {
  const stop = new AbortController();
  const start: typeof run = () => {
    stop.abort();
    return Promise.reject(new Failed('Stopped'));
  };
  await expect(install('ffmpeg', { ...o, step: step(stop.signal) }, start)).rejects.toThrow(
    /^Stopped$/,
  );
});
