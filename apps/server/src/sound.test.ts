import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type Job, type Kit, type SoundView } from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
const log = join(s.tmp, 'fake.jsonl');
let id = '';
let dir = '';
const ran = () =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(
          (l) => JSON.parse(l) as { script?: string; cmd: string; rest: string[]; text?: string },
        )
    : [];
const sound = async () => (await s.call<SoundView>('GET', `/api/flights/${id}/sound`)).body;
const choose = (body: object) =>
  s.call<{ error?: string }>('PUT', `/api/flights/${id}/sound`, body);
const start = async (what: string, body: object = {}) => {
  const { id: job } = (await s.call<Job>('POST', `/api/flights/${id}/${what}`, body)).body;
  return until(() =>
    s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
  );
};
const send = async (name: string, bytes: Buffer, type = 'application/octet-stream') => {
  const r = await s.app.inject({
    method: 'POST',
    url: `/api/flights/${id}/music?kind=own&name=${encodeURIComponent(name)}`,
    headers: { ...s.headers, 'content-type': type },
    payload: bytes,
  });
  return { status: r.statusCode, body: r.json<{ id?: string; error?: string }>() };
};
const film = async () => (await s.view(id)).films[0]!;

beforeAll(async () => {
  await s.start();
  process.env['FAKE_LOG'] = log;
  const { ffmpeg } = s.config.tools;
  const video = join(s.tmp, 'Evening.mp4');
  execFileSync(ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=12'],
    ...['-f', 'lavfi', '-i', 'sine=duration=12', '-c:v', 'libx264', '-preset', 'ultrafast', video],
  ]);
  const made = await s.call<{ id: string }>('POST', '/api/open', {
    path: video,
    takes: ['Evening'],
  });
  id = made.body.id;
  dir = s.flights.folder(id);
  await s.ready(id);
  expect((await s.run(id, 'cut')).error).toBe('');
}, 60_000);
afterAll(() => {
  delete process.env['FAKE_LOG'];
  return s.clear();
});

it('starts empty, and a film without music is rendered as before', async () => {
  expect(await sound()).toMatchObject({ brief: null, tracks: [], music: null, missing: '' });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true });
  expect(existsSync(join(dir, 'studio', 'picture.mp4'))).toBe(false);
  expect(ran().some((r) => r.script)).toBe(false);
}, 40_000);

it('asks Claude, composes samples, and searches with safe words', async () => {
  expect((await s.run(id, 'music', 'No drums')).error).toBe('');
  expect(ran().find((r) => r.text?.includes('No drums'))?.text).toContain('THE CUT');
  expect((await sound()).brief).toMatchObject({
    search: ['calm acoustic guitar', 'warm piano strings'],
  });
  expect((await start('samples')).error).toBe('');
  expect((await start('samples')).error).toBe('');
  expect((await start('search', { text: '--out x calm guitar' })).error).toBe('');
  expect(ran().find((r) => r.cmd === 'search')?.rest[0]).toBe('out x calm guitar');
  expect((await start('search', { text: 'nothing' })).error).toContain('try other words');
  const { tracks } = await sound();
  // A second go has other samples: it never writes over one that may be chosen.
  expect(tracks.filter((t) => t.kind === 'composed')).toHaveLength(4);
  expect(
    tracks
      .filter((t) => t.kind === 'found')
      .map((t) => [t.title, t.licence, t.credit !== ''])
      .sort(),
  ).toEqual([
    ['Slow river', 'cc0', false],
    ['Été en montagne', 'by', true],
  ]);
  const heard = await s.call('GET', `/media/${id}/${tracks[0]!.file}`);
  expect([heard.status, heard.type]).toEqual([200, 'audio/wav']);
}, 60_000);

it('lays the chosen sample on the picture that is there, and says when the film is behind', async () => {
  const sample = (await sound()).tracks.find((t) => t.id.startsWith('samples/fingerstyle'))!;
  expect((await choose({ music: sample.id })).status).toBe(200);
  expect(await film()).toMatchObject({ current: false });
  const clip = () => statSync(join(dir, 'edit', 'clip-00.mp4')).mtimeMs;
  const encoded = clip();
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true });
  expect(clip()).toBe(encoded);
  const spec = JSON.parse(readFileSync(join(dir, 'studio', 'music', 'spec.json'), 'utf8')) as {
    duration: number;
    sections: { at: number }[];
  };
  expect(spec.sections[0]).toEqual({ at: 0, energy: 1 });
  expect(spec.duration).toBeGreaterThan(5);
  const composed = () => ran().filter((r) => r.cmd === 'compose').length;
  expect(composed()).toBe(1);
  // Louder is only another mix.
  expect((await choose({ level: 'lead' })).status).toBe(200);
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  const mixes = ran().filter((r) => r.cmd === 'mix');
  expect(mixes.map((m) => m.rest[m.rest.indexOf('--game-under') + 1])).toEqual(['-8', '7']);
  expect(composed()).toBe(1);
}, 60_000);

it('credits free music in the kit', async () => {
  const by = (await sound()).tracks.find((t) => t.licence === 'by')!;
  await choose({ music: by.id });
  expect((await s.run(id, 'render')).error).toBe('');
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(ran().at(-1)?.text).toContain('licensed under CC BY 4.0');
  // The stand-in forgets the credit: the kit says so.
  const kit = (await s.call<Kit>('GET', `/api/flights/${id}/kit`)).body;
  expect(kit.problems).toContain('Ana Lima');
}, 60_000);

it('takes in the user’s own files, by the page or by the folder', async () => {
  const wav = readFileSync(join(dir, (await sound()).tracks[0]!.file));
  expect((await send('../../Söng "one".wav', wav)).body.id).toBe('own/Söng one.wav');
  expect((await send('../../Söng "one".wav', wav)).body.id).toBe('own/Söng one 2.wav');
  expect((await send('page.html', wav)).status).toBe(422);
  expect((await send('text.mp3', Buffer.from('not music'))).body.error).toContain('No sound');
  expect((await send('x.wav', Buffer.from('{}'), 'application/json')).status).toBe(415);
  expect(readdirSync(join(dir, 'studio')).filter((f) => f.endsWith('.part'))).toEqual([]);
  mkdirSync(join(dir, 'music', 'own'), { recursive: true });
  writeFileSync(join(dir, 'music', 'own', 'By hand.wav'), wav);
  writeFileSync(join(dir, 'music', 'own', 'notes.txt'), 'x');
  const own = (await sound()).tracks.filter((t) => t.kind === 'own');
  expect(own.map((t) => t.title).sort()).toEqual(['By hand', 'Söng one', 'Söng one 2']);

  // Nothing is used before the user says whose it is.
  const track = { music: 'own/By hand.wav' };
  expect((await choose(track)).status).toBe(422);
  expect((await choose({ ...track, terms: { licence: 'cc-by' } })).status).toBe(422);
  expect((await choose({ music: 'own/../../edl.json' })).status).toBe(404);
  const terms = { licence: 'cc-by', credit: 'Song by Ana' };
  expect((await choose({ ...track, terms })).status).toBe(200);
  expect((await s.run(id, 'render')).error).toBe('');
  const fit = ran().findLast((r) => r.cmd === 'fit')!;
  expect(fit.rest.slice(-4)).toEqual(['--licence', 'cc-by', '--credit', 'Song by Ana']);
}, 60_000);

it('never adds a file through a folder that leads out of the flight', async () => {
  const own = join(dir, 'music', 'own');
  const away = join(s.tmp, 'away');
  const wav = readFileSync(join(own, 'By hand.wav'));
  mkdirSync(away);
  renameSync(own, `${own}-kept`);
  symlinkSync(away, own, 'junction');
  expect((await send('x.wav', wav)).status).toBe(404);
  expect(readdirSync(away)).toEqual([]);
  unlinkSync(own);
  renameSync(`${own}-kept`, own);
});

it('says where music that is too short ends', async () => {
  const wav = readFileSync(join(dir, (await sound()).tracks[0]!.file));
  await send('Short song.wav', wav);
  await choose({ music: 'own/Short song.wav', terms: { licence: 'own' } });
  expect((await s.run(id, 'render')).error).toBe('');
  const { musicEnds } = await film();
  expect(musicEnds).toBeCloseTo(4, 0);
  // One that is as short, with a part that can be repeated, lasts to the end.
  await choose({ music: 'own/By hand.wav' });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
}, 60_000);

it('keeps to the music that a render started with', async () => {
  const [mine, other] = ['own/By hand.wav', 'own/Short song.wav'];
  const during = async (music: string | null) => {
    const { id: job } = (await s.call<Job>('POST', `/api/flights/${id}/do/render`)).body;
    expect((await choose({ music })).status).toBe(200);
    return until(() =>
      s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
    );
  };
  await choose({ music: mine });
  expect((await during(other)).error).toBe('');
  expect(await film()).toMatchObject({ current: false });
  await choose({ music: mine });
  // It has no other track in it: the short one would tell where it ends.
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
  expect((await during(null)).error).toBe('');
  expect(await film()).toMatchObject({ current: false });
  await choose({ music: mine });
  expect(await film()).toMatchObject({ current: true });
}, 60_000);

it('goes back to a film without music, with the picture that is there', async () => {
  const encoded = statSync(join(dir, 'edit', 'clip-00.mp4')).mtimeMs;
  const chapters = readFileSync(join(dir, 'final.chapters.txt'), 'utf8');
  const stale = async () => (await s.call<Kit>('GET', `/api/flights/${id}/kit`)).body.stale;
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(await stale()).toBe(false);
  await choose({ music: null });
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
  // That picture is older than the kit, but the film is another one now.
  expect(await stale()).toBe(true);
  expect(existsSync(join(dir, 'studio', 'picture.mp4'))).toBe(false);
  expect(statSync(join(dir, 'edit', 'clip-00.mp4')).mtimeMs).toBe(encoded);
  expect(readFileSync(join(dir, 'final.chapters.txt'), 'utf8')).toBe(chapters);
}, 40_000);
