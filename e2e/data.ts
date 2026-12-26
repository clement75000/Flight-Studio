import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The folder of this run. Two runs side by side each have their own (`E2E_DATA`, with `E2E_PORT`). */
export const data = resolve(process.env['E2E_DATA'] ?? '.data/e2e');
/** Where the page is entered, with the server's key. */
export const door = () => `/?key=${readFileSync(join(data, 'key'), 'utf8').trim()}`;
