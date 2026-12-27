import { homedir } from 'node:os';
import type { SetupId } from '@flight-studio/core';
import type { Step } from './prepare';
import { setUpPython } from './python';
import { Failed, run } from './run';
import { winget } from './winget';

const MARKETPLACE = 'clement75000/Claude-Skills';
const PLUGIN = 'media@claude-skills';

export interface InstallOptions {
  /** The app's own folder. */
  readonly data: string;
  /** The command that starts Claude Code: its plugins are its own to install. */
  readonly claude: readonly string[] | null;
  readonly step: Step;
}

/** Installs one part that is missing. What is run is fixed here: nothing of a request ends up in a command. */
export async function install(
  id: SetupId,
  { data, claude, step }: InstallOptions,
  start: typeof run = run,
): Promise<void> {
  switch (id) {
    case 'ffmpeg':
      step.say('Installing ffmpeg', null);
      await winget('ffmpeg', step.signal, start);
      return;
    case 'skills':
      await installSkills(claude, step, start);
      return;
    case 'sound':
    case 'music':
      await setUpPython(data, id, step, start);
  }
}

async function installSkills(
  claude: readonly string[] | null,
  step: Step,
  start: typeof run,
): Promise<void> {
  const [program, ...before] = claude ?? [];
  if (!program)
    throw new Failed(
      'The media skills are a plugin of Claude Code. Install Claude Code first, and sign in.',
    );
  // Not from a flight's folder or the app's: a project there could have settings of its own.
  const o = { signal: step.signal, cwd: homedir() };
  const plugin = (...args: string[]) => start(program, [...before, 'plugin', ...args], o);
  step.say('Looking for the media skills', null);
  let first: unknown;
  try {
    await plugin('marketplace', 'add', MARKETPLACE);
  } catch (e) {
    // It may be there already. If not, the next step fails, and this says why.
    first = e;
  }
  step.signal.throwIfAborted();
  step.say('Installing the media skills', null);
  try {
    await plugin('install', PLUGIN);
  } catch (e) {
    if (step.signal.aborted) throw e;
    const why = first ?? e;
    throw new Failed(
      `The media skills could not be installed. Claude Code said: ${why instanceof Error ? why.message : String(why)}`,
    );
  }
}
