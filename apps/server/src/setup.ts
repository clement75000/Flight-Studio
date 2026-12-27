import { SETUP_JOB, THE_PC, type Job, type SetupId } from '@flight-studio/core';
import { setUpPython } from '@flight-studio/media';
import type { Config } from './config';
import type { Jobs } from './jobs';
import { Refused } from './refused';

/** Sets up a part of the app that needs packages of Python. In the queue, so never while something is recorded. */
export function setUp(config: Config, jobs: Jobs, id: SetupId, install = setUpPython): Job {
  if (!config.checks().some((c) => c.setup === id))
    throw new Refused(409, 'This is set up already.');
  return jobs.add(THE_PC, SETUP_JOB[id], (step) => install(config.data, id, step));
}
