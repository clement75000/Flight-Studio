import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { join, sep } from 'node:path';
import { CHART_FILE, type Charts } from '@flight-studio/core';

export const CHART_FOLDER = 'assets/charts';
/** More than any airport has. */
const MOST = 100;

/** A file somebody put in the flight's folder for charts. */
export interface Added {
  /** From the flight's folder. */
  readonly file: string;
  readonly bytes: number;
  /** When it was last written to. */
  readonly at: number;
}
/** Another file under the same name counts as a new one. */
export const stampOf = (a: Pick<Added, 'file' | 'bytes'>): string => `${a.file}|${a.bytes}`;

/**
 * Files in the folder for charts that the app does not know: neither on its list nor passed over before. One that the
 * app or the skill put there has a picture under its own name, also when the user took it off the list since.
 */
export function addedTo(flight: string, c: Pick<Charts, 'list' | 'passed'>): Added[] {
  const dir = join(flight, CHART_FOLDER);
  // A folder that is a link may lead anywhere.
  if (!existsSync(dir) || !realpathSync(dir).startsWith(realpathSync(flight) + sep)) return [];
  const known = new Set(c.list.map((x) => x.file));
  const passed = new Set(c.passed.map(stampOf));
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && CHART_FILE.test(e.name) && !known.has(`${CHART_FOLDER}/${e.name}`))
    .filter((e) => !existsSync(join(flight, 'assets', 'plain', e.name.replace(CHART_FILE, '.png'))))
    .flatMap((e) => {
      const s = lstatSync(join(dir, e.name), { throwIfNoEntry: false });
      const file = `${CHART_FOLDER}/${e.name}`;
      return s ? [{ file, bytes: s.size, at: Math.max(s.mtimeMs, s.ctimeMs, s.birthtimeMs) }] : [];
    })
    .filter((a) => !passed.has(stampOf(a)))
    .sort((a, b) => a.file.localeCompare(b.file))
    .slice(0, MOST);
}

/** What a file is, by its content. */
export function typeOf(file: string): 'pdf' | 'png' | 'jpg' | null {
  const b = Buffer.alloc(8);
  const f = openSync(file, 'r');
  try {
    readSync(f, b, 0, 8, 0);
  } finally {
    closeSync(f);
  }
  return b.subarray(0, 5).toString('latin1') === '%PDF-'
    ? 'pdf'
    : b.subarray(0, 4).toString('hex') === '89504e47'
      ? 'png'
      : b.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'jpg'
        : null;
}
