import { SETUP_JOB, THE_PC, type Job, type SetupId } from '@flight-studio/core';
import type { install } from '@flight-studio/media';
import type { Talk } from './claude';
import type { Config } from './config';
import type { Jobs } from './jobs';
import { Refused } from './refused';

export type Installer = (...a: Parameters<typeof install>) => Promise<void>;
interface Needs {
  readonly config: Config;
  readonly jobs: Jobs;
  readonly install: Installer;
}

/** Installs a part that is missing. In the queue, so never while something is recorded. */
export function setUp({ config, jobs, install }: Needs, id: SetupId): Job {
  const missing = () => config.checks().find((c) => c.setup === id);
  if (!missing()) throw new Refused(409, 'This is set up already.');
  return jobs.add(THE_PC, SETUP_JOB[id], async (step) => {
    try {
      await install(id, { data: config.data, claude: config.claudeFound, step });
    } finally {
      config.refresh();
    }
    const still = missing();
    if (still)
      throw new Error(
        `${still.name} was installed, but the app can’t find it yet. Close Flight-Studio and start it again.`,
      );
  });
}

/** Installs what the pilot asked for in a conversation, which shows how it goes. Set to ask first, it shows the key. */
export function setUpAsked(needs: Needs, parts: readonly SetupId[], talk: Talk): void {
  for (const id of parts) {
    try {
      if (needs.config.settings.may.install === 'on') setUp(needs, id);
    } catch (e) {
      // It is there by now, or on its way: the conversation shows which.
      if (!(e instanceof Refused)) throw e;
    }
    talk.setUp(id);
  }
}
