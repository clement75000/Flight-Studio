import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { nothingFlown, type ChartsView, type Job } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
const log = join(s.tmp, 'asked.jsonl');
let id = '';
let dir = '';
const view = async () => (await s.call<ChartsView>('GET', `/api/flights/${id}/charts`)).body;
const kinds = async () => (await view()).list.map((c) => c.kind);
const put = (name: string, body = '%PDF-1.4 mine') => {
  mkdirSync(join(dir, 'assets', 'charts'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'charts', name), body);
};
const asked = () =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args: string[]; text: string });
const searched = () => asked().some((a) => a.args.includes('WebSearch,WebFetch'));
const jobs = () => s.jobs.list.filter((j) => j.kind === 'charts');
/** What an open page does until the files are taken in. */
const taken = async (): Promise<Job> => {
  const before = jobs().length;
  return until(async () => {
    await view();
    const j = jobs()[before];
    return j && !['waiting', 'running'].includes(j.state) && j;
  });
};

beforeAll(async () => {
  process.env['FAKE_LOG'] = log;
  await s.start();
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(s.config.tools.ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=60'],
    ...['-f', 'lavfi', '-i', 'sine=duration=60', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  id = (await s.call<{ id: string }>('POST', '/api/open', { path: video, takes: ['Evening'] })).body
    .id;
  dir = s.flights.folder(id);
  await s.ready(id);
}, 60_000);
beforeEach(() => {
  writeFileSync(log, '');
});
afterAll(async () => {
  Reflect.deleteProperty(process.env, 'FAKE_LOG');
  await s.clear();
});

it('takes in the charts the user put in the folder, without a click and without the web', async () => {
  put('AD2 arrival (1).pdf');
  put('AD2approach_39.pdf');
  put('Another airport.pdf');
  put('A saved page.pdf', '<html>');
  put('notes.txt', 'mine');
  // Just written: more may be on their way.
  expect((await view()).added).toHaveLength(4);
  expect(jobs()).toEqual([]);

  expect((await taken()).error).toBe('');
  const v = await view();
  expect(v.list).toMatchObject([
    {
      ...{ kind: 'arrival', id: 'lpma-star', by: 'own', drawn: 'assets/lpma-star.png' },
      file: 'assets/charts/AD2 arrival (1).pdf',
    },
    {
      ...{ kind: 'approach', id: 'lpma-approach', by: 'own', drawn: 'assets/lpma-approach.png' },
      file: 'assets/charts/AD2approach_39.pdf',
    },
  ]);
  expect(v.list[0]?.title).toBe('As printed on AD2 arrival (1).pdf');
  expect(v.added).toEqual([]);
  expect(v.passed.map((p) => [p.file, p.why])).toEqual([
    ['assets/charts/A saved page.pdf', 'It is not a PDF, PNG or JPEG file.'],
    ['assets/charts/Another airport.pdf', 'It is the chart of another airport.'],
  ]);
  expect(searched()).toBe(false);
  // The user's files are as they were, and nothing made for Claude's eyes stays.
  expect(readFileSync(join(dir, 'assets/charts/AD2 arrival (1).pdf'), 'utf8')).toBe(
    '%PDF-1.4 mine',
  );
  expect(readdirSync(join(dir, 'assets', 'charts'))).toHaveLength(5);
  expect(readdirSync(join(dir, 'studio', 'sheets')).filter((n) => n.startsWith('_'))).toEqual([]);
}, 60_000);

it('looks at each file once', async () => {
  const n = jobs().length;
  const later = Date.now() + 60_000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
  await view();
  await s.view(id);
  clock.mockRestore();
  expect(jobs()).toHaveLength(n);
  expect(asked()).toEqual([]);
});

it('leaves alone what was taken off the list, and what the app downloaded', async () => {
  await s.call('DELETE', `/api/flights/${id}/charts/lpma-approach`);
  expect((await view()).added).toEqual([]);
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(await kinds()).toEqual(['departure-ground', 'departure', 'arrival', 'arrival-ground']);
  await s.call('DELETE', `/api/flights/${id}/charts/lppt-sid`);
  const v = await view();
  expect([v.added, v.passed.length]).toEqual([[], 2]);
  expect(existsSync(join(dir, 'assets/charts/lppt-sid.pdf'))).toBe(true);
}, 60_000);

it('takes another file under an old name for a new one, and begins again by hand after a failure', async () => {
  put('AD2approach_39.pdf', '%PDF-1.4 a newer edition');
  expect((await view()).added).toEqual(['AD2approach_39.pdf']);
  // Claude can't be asked now: it isn't tried again and again.
  const found = vi.spyOn(s.config, 'claudeFound', 'get').mockReturnValue(null);
  const n = jobs().length;
  await until(async () => {
    await view();
    return s.studio.charts
      .kept(id)
      .begun.some((b) => b.startsWith('assets/charts/AD2approach_39.pdf|24'));
  });
  found.mockRestore();
  await view();
  expect(jobs()).toHaveLength(n);
  expect((await view()).added).toEqual(['AD2approach_39.pdf']);
  // The key on the page does it all: this file, and the search for what is still missing.
  expect((await s.run(id, 'charts')).error).toBe('');
  expect(await kinds()).toContain('approach');
  expect(searched()).toBe(true);
}, 60_000);

it('asks for nothing when every chart is there, or nobody knows the airports', async () => {
  expect(await kinds()).toHaveLength(5);
  put('departure of old.pdf');
  expect((await view()).added).toEqual([]);
  await s.call('PUT', `/api/flights/${id}/charts`, { flown: nothingFlown() });
  expect((await view()).added).toEqual([]);
  expect(asked()).toEqual([]);
});
