import { renameSync, writeFileSync } from 'node:fs';

/** Replaces the state file whole. False when Windows does not allow it now, as while it is being read or scanned. */
export function writeState(file: string, state: object): boolean {
  const next = `${file}.${process.pid}`;
  try {
    writeFileSync(next, JSON.stringify(state));
    renameSync(next, file);
    return true;
  } catch {
    return false;
  }
}

/** The last word has no next beat to make up for it, and without it a good take counts as lost: it is tried again. */
export async function writeLastState(
  file: string,
  state: object,
  { tries = 60, wait = 250 }: { tries?: number; wait?: number } = {},
): Promise<boolean> {
  for (let n = 0; n < tries; n++) {
    if (writeState(file, state)) return true;
    await new Promise((r) => setTimeout(r, wait));
  }
  return false;
}
