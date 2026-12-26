import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeLastState, writeState } from './state';

let dir = '';
let file = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fs-state-'));
  file = join(dir, 'recording.json');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});
/** A folder of that name can't be replaced by a file: it stands for a file that Windows holds. */
const hold = () => {
  mkdirSync(join(file, 'held'), { recursive: true });
};

it('says whether the state was written', () => {
  expect(writeState(file, { state: 'recording' })).toBe(true);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ state: 'recording' });
  rmSync(file);
  hold();
  expect(writeState(file, { state: 'recording' })).toBe(false);
});

it('gets its last word through once the file is free again', async () => {
  hold();
  setTimeout(() => {
    rmSync(file, { recursive: true });
  }, 60);
  expect(await writeLastState(file, { state: 'done' }, { wait: 20 })).toBe(true);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ state: 'done' });
});

it('gives up in the end, so the recorder never stays behind', async () => {
  hold();
  expect(await writeLastState(file, { state: 'done' }, { tries: 3, wait: 5 })).toBe(false);
});
