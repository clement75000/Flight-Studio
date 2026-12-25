import { access, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PIPE = '\\\\.\\pipe\\Microsoft Flight Simulator\\SimConnect';
/** Without the simulator's own pipe, the slower search (registry, then port) is only made this often. */
const SEARCH_MS = 60_000;

/** After a wait of its own the simulator is tried again, but not while it is closing. */
export const RETRY_MS = 5000;
export const AFTER_QUIT_MS = 30_000;
let quitAt = -Infinity;
/** The simulator said that it is closing: no link of ours, old or new, comes back to it meanwhile. */
export const sawQuit = () => {
  quitAt = Date.now();
};
export const isClosing = (now = Date.now()) => now >= quitAt && now - quitAt < AFTER_QUIT_MS;

/**
 * Whether trying to connect is worth it now, asked every few seconds while nobody flies.
 * `never`: a SimConnect.cfg that node-simconnect can't read; it would throw where nobody can catch it.
 */
export function makeReach(o: { folders?: readonly string[]; pipe?: string } = {}) {
  const { folders = [process.cwd(), homedir()], pipe = PIPE } = o;
  let searched = -Infinity;
  return async (now = Date.now()): Promise<'try' | 'absent' | 'never'> => {
    if (isClosing(now)) return 'absent';
    for (const f of folders) {
      const cfg = await readFile(join(f, 'SimConnect.cfg'), 'utf8').catch(() => null);
      if (cfg === null) continue;
      const has = (line: RegExp) => line.test(cfg);
      return has(/^\s*\[SimConnect/m) &&
        has(/^\s*Protocol\s*=\s*"?ipv4"?\s*$/im) &&
        !has(/^\s*Protocol\s*=\s*(?!"?ipv4"?\s*$)/im) &&
        has(/^\s*Address\s*=\s*\S/m) &&
        has(/^\s*Port\s*=\s*\d/m)
        ? 'try'
        : 'never';
    }
    const up = await access(pipe).then(
      () => true,
      () => false,
    );
    if (up) return 'try';
    if (now - searched < SEARCH_MS) return 'absent';
    searched = now;
    return 'try';
  };
}
