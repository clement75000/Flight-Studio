import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import nodeSimConnect from 'node-simconnect';

const { open, Protocol } = nodeSimConnect;

const PIPES = '\\\\.\\pipe\\';
const PIPE = 'Microsoft Flight Simulator\\SimConnect';
/** The port the simulator listens on beside its pipe, as its own SimConnect.xml sets it. */
const PORT = { host: '127.0.0.1', port: 500 };
const FOLDERS: readonly string[] = [process.cwd(), homedir()];
const CONFIG = 'SimConnect.cfg';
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
 * Connects by the simulator's port, and by its pipe only where nothing listens on that port. The pipe has 64 places.
 * node-simconnect uses one up just to see whether it is there, and the simulator may not free them: once they are
 * gone, the pipe refuses everybody until the simulator is started again.
 */
export async function openSim(name: string, folders = FOLDERS) {
  // A SimConnect.cfg says where to go: node-simconnect follows it.
  if (!folders.some((f) => existsSync(join(f, CONFIG))))
    try {
      return await open(name, Protocol.KittyHawk, PORT);
    } catch (e) {
      // Somebody is there and says nothing yet: a simulator that loads. Its pipe would not answer either.
      if ((e as NodeJS.ErrnoException).code !== 'ECONNREFUSED') throw e;
    }
  return open(name, Protocol.KittyHawk);
}

/**
 * Whether trying to connect is worth it now, asked every few seconds while nobody flies.
 * `never`: a SimConnect.cfg that node-simconnect can't read; it would throw where nobody can catch it.
 */
export function makeReach(o: { folders?: readonly string[]; pipes?: string; pipe?: string } = {}) {
  const { folders = FOLDERS, pipes = PIPES, pipe = PIPE } = o;
  let searched = -Infinity;
  return async (now = Date.now()): Promise<'try' | 'absent' | 'never'> => {
    if (isClosing(now)) return 'absent';
    for (const f of folders) {
      const cfg = await readFile(join(f, CONFIG), 'utf8').catch(() => null);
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
    // Looked up in the list: to touch the pipe itself would use up one of its places.
    const up = await readdir(pipes).then(
      (names) => names.includes(pipe),
      () => false,
    );
    if (up) return 'try';
    if (now - searched < SEARCH_MS) return 'absent';
    searched = now;
    return 'try';
  };
}
