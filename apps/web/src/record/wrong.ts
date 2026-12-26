import type { Recording } from '@flight-studio/core';
import { ApiError } from '../shared/api';
import { size } from '../shared/format';
import { errorText } from '../shared/ui';

/** The recorder writes twice a second and the server tells of it every second: after this long, something is wrong. */
export const SILENT_MS = 10_000;
/** The sound and the simulator come a moment after the picture. */
const COMING_MS = 5000;
const LOW = 10e9;

/** What is wrong with a recording, and what that means for the pilot. Null when all is well. `now` is when the server said it. */
export function wrongWith(
  r: Recording,
  now: number,
  lost: boolean,
): { what: string; so: string } | null {
  // Nothing newer is known then, so nothing else is claimed.
  if (lost)
    return {
      what: 'This page has lost Flight-Studio',
      so: 'The recording goes on. This page comes back by itself.',
    };
  if (r.state !== 'recording') return null;
  if (now - r.beat > SILENT_MS)
    return {
      what: 'The recorder has stopped answering',
      so: 'Look at the PC. What it filmed up to now is kept.',
    };
  const low = r.freeBytes < LOW;
  const coming = now - r.startedAt < COMING_MS;
  const all = [
    ...(low ? [`Only ${size(r.freeBytes)} left on the disk`] : []),
    ...(r.sound || coming ? [] : ['No sound']),
    ...(r.simulator || coming ? [] : ['No flight data']),
  ];
  const [first, ...rest] = all;
  if (!first) return null;
  return {
    what: [first, ...rest.map((t) => t.toLowerCase())].join(', '),
    so: low
      ? 'At 2 GB the recording ends by itself, and is kept.'
      : r.sound || coming
        ? 'The picture is recorded. The data comes back by itself.'
        : 'The picture is recorded. To mend it, stop and make a test.',
  };
}

/** Why a key did nothing, short enough to read while flying. */
export const refused = (e: unknown): string =>
  e instanceof ApiError && e.status === 0
    ? 'Flight-Studio is not answering. Try again, or use the PC.'
    : errorText(e);
