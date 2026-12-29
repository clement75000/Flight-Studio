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
import { Storage } from './storage';
import { duration } from '@flight-studio/media';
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
const change = (body: object) =>
  s.call<{ error?: string }>('PUT', `/api/flights/${id}/sound`, body);
/** This track and no other. */
const choose = async (music: string | null, terms?: object) => {
  const { use } = await sound();
  const off = Object.fromEntries(use.map((t) => [t, false]));
  const on = music === null ? off : { ...off, [music]: true };
  return change({ on, ...(terms && music !== null ? { terms: { [music]: terms } } : {}) });
};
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
  expect(await sound()).toMatchObject({ brief: null, tracks: [], use: [], missing: '' });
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
  expect((await choose(sample.id)).status).toBe(200);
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
  expect((await change({ level: 'lead' })).status).toBe(200);
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  const mixes = ran().filter((r) => r.cmd === 'mix');
  expect(mixes.map((m) => m.rest[m.rest.indexOf('--game-under') + 1])).toEqual(['-8', '7']);
  expect(composed()).toBe(1);
}, 60_000);

it('credits free music in the kit', async () => {
  const by = (await sound()).tracks.find((t) => t.licence === 'by')!;
  await choose(by.id);
  expect((await s.run(id, 'render')).error).toBe('');
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(ran().at(-1)?.text).toContain('licensed under CC BY 4.0');
  // The stand-in forgets the credit: the kit says so.
  const kit = (await s.call<Kit>('GET', `/api/flights/${id}/kit`)).body;
  expect(kit.problems[kit.pieces[0]!.file]).toContain('Ana Lima');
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
  const track = 'own/By hand.wav';
  expect((await choose(track)).status).toBe(422);
  expect((await choose(track, { licence: 'cc-by' })).status).toBe(422);
  expect((await choose('own/../../edl.json')).status).toBe(404);
  const terms = { licence: 'cc-by', credit: 'Song by Ana' };
  expect((await choose(track, terms)).status).toBe(200);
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
  await choose('own/Short song.wav', { licence: 'own' });
  expect((await s.run(id, 'render')).error).toBe('');
  const { musicEnds } = await film();
  expect(musicEnds).toBeCloseTo(4, 0);
  // One that is as short, with a part that can be repeated, lasts to the end.
  await choose('own/By hand.wav');
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
}, 60_000);

it('keeps to the music that a render started with', async () => {
  const [mine, other] = ['own/By hand.wav', 'own/Short song.wav'];
  const during = async (music: string | null) => {
    const { id: job } = (await s.call<Job>('POST', `/api/flights/${id}/do/render`)).body;
    expect((await choose(music)).status).toBe(200);
    return until(() =>
      s.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
    );
  };
  await choose(mine);
  expect((await during(other)).error).toBe('');
  expect(await film()).toMatchObject({ current: false });
  await choose(mine);
  // It has no other track in it: the short one would tell where it ends.
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
  expect((await during(null)).error).toBe('');
  expect(await film()).toMatchObject({ current: false });
  await choose(mine);
  expect(await film()).toMatchObject({ current: true });
}, 60_000);

it('fits several tracks to the story by itself, and joins them', async () => {
  const jobs = () => s.jobs.list.filter((j) => j.kind === 'music');
  const fitted = (count: number) =>
    until(() => {
      const last = jobs().at(-1);
      return jobs().length === count && ['done', 'failed'].includes(last?.state ?? '') && last;
    });
  const { ffmpeg } = s.config.tools;
  const names = ['One.wav', 'Two.wav', 'Three.wav'];
  for (const [i, n] of names.entries())
    execFileSync(ffmpeg, [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${300 + 100 * i}:duration=30`],
      join(dir, 'music', 'own', n),
    ]);
  const ids = names.map((n) => `own/${n}`);
  const before = jobs().length;
  await choose(null);
  // One answer for all of them.
  const said = { licence: 'cc-by', credit: 'Three songs by Ana' };
  await change({
    on: Object.fromEntries(ids.map((t) => [t, true])),
    terms: Object.fromEntries(ids.map((t) => [t, said])),
  });
  expect((await fitted(before + 1)).error).toBe('');
  const v = await sound();
  expect(v).toMatchObject({ use: ids, waiting: [] });
  expect(v.parts.map((p) => p.track)).toEqual(ids.slice(0, 2));
  expect(v.parts[1]!.at).toBeCloseTo(v.starts.find((c) => c.clip === 'c3')!.at, 3);
  expect(v.left).toEqual({ [ids[2]!]: 'Two pieces tell this story.' });
  // Claude is told what can be measured.
  const prompt = ran().findLast((r) => r.text?.includes('THE TRACKS'))!.text!;
  expect(prompt).toContain('"bpm":100');

  const fits = () => ran().filter((r) => r.cmd === 'fit');
  const count = fits().length;
  expect((await s.run(id, 'render')).error).toBe('');
  const [one, two] = fits().slice(count);
  expect(fits()).toHaveLength(count + 2);
  // The first is one uncut stretch that goes out; the last starts so that it ends with the film.
  expect(one!.rest.join(' ')).toContain('--phrases 0-end');
  const of = (r: typeof one, name: string) => Number(r!.rest[r!.rest.indexOf(name) + 1]);
  expect(of(two, '--start')).toBeCloseTo(30 - of(two, '--duration'), 1);
  expect(two!.rest).not.toContain('--end');
  const made = join(dir, 'studio', 'music');
  const picture = await duration(s.config.tools, join(dir, 'final.mp4'));
  expect(await duration(s.config.tools, join(made, 'music.wav'))).toBeCloseTo(picture, 0);
  expect(readdirSync(made).sort()).toEqual(['credit.txt', 'made.json', 'music.wav']);
  expect(readFileSync(join(made, 'credit.txt'), 'utf8')).toBe('Three songs by Ana');
  expect(await film()).toMatchObject({ current: true, musicEnds: null });

  // Taking one out asks nobody, and neither does taking it in again.
  await change({ on: { [ids[1]!]: false } });
  expect((await sound()).parts.map((p) => p.track)).toEqual([ids[0]]);
  expect(await film()).toMatchObject({ current: false });
  await change({ on: { [ids[1]!]: true } });
  expect((await sound()).waiting).toEqual([]);
  expect(jobs()).toHaveLength(before + 1);
  // The user can say what should be different.
  const again = await s.call('POST', `/api/flights/${id}/sound/fit`, { text: 'Calmer' });
  expect(again.status).toBe(200);
  expect((await fitted(before + 2)).error).toBe('');
  expect(ran().findLast((r) => r.text)?.text).toContain('"Calmer"');
  // Another cut is another story.
  expect((await s.run(id, 'cut')).error).toBe('');
  expect(await sound()).toMatchObject({ waiting: [] });
  expect(ran().findLast((r) => r.text)?.text).toContain('THE TRACKS');
  await choose('own/By hand.wav');
}, 90_000);

it('goes back to a film without music, with the picture that is there', async () => {
  const encoded = statSync(join(dir, 'edit', 'clip-00.mp4')).mtimeMs;
  const chapters = readFileSync(join(dir, 'final.chapters.txt'), 'utf8');
  const stale = async () => (await s.call<Kit>('GET', `/api/flights/${id}/kit`)).body.stale;
  expect((await s.run(id, 'publish')).error).toBe('');
  expect(await stale()).toBe(false);
  await choose(null);
  expect(await film()).toMatchObject({ current: false });
  expect((await s.run(id, 'render')).error).toBe('');
  expect(await film()).toMatchObject({ current: true, musicEnds: null });
  // That picture is older than the kit, but the film is another one now.
  expect(await stale()).toBe(true);
  expect(existsSync(join(dir, 'studio', 'picture.mp4'))).toBe(false);
  expect(statSync(join(dir, 'edit', 'clip-00.mp4')).mtimeMs).toBe(encoded);
  expect(readFileSync(join(dir, 'final.chapters.txt'), 'utf8')).toBe(chapters);
}, 40_000);

it('removes a file of the user’s, to the bin only, and forgets what was said of it', async () => {
  const at = (file: string) => `/api/flights/${id}/music?file=${encodeURIComponent(file)}`;
  const remove = (file: string) => s.call<{ error?: string }>('DELETE', at(file));
  const [mine, other] = ['own/By hand.wav', 'own/Short song.wav'];
  const ids = async () => (await sound()).tracks.map((t) => t.id);
  await choose(mine);

  // Only what the user added, and nothing while a job may read it.
  const sample = (await ids()).find((t) => t.startsWith('samples/'))!;
  for (const no of [sample, `own/../${sample}/sample.wav`, 'own/notes.txt', 'own/', 'own/x.wav'])
    expect((await remove(no)).status).toBe(404);
  const release = s.jobs.hold(id);
  expect((await remove(mine)).status).toBe(409);
  release();

  const full = {
    look: () => Promise.resolve('off' as const),
    send: () => Promise.resolve('failed' as const),
  };
  const app = await s.server({
    storage: new Storage(s.config, s.flights, s.jobs, s.recordings, full),
  });
  const kept = await app.inject({ method: 'DELETE', url: at(mine), headers: s.headers });
  expect(kept.json<{ error: string }>().error).toContain('it was not removed');
  await app.close();
  expect(await sound()).toMatchObject({ use: [mine] });

  expect((await remove(other)).status).toBe(200);
  expect(await sound()).toMatchObject({ use: [mine] });
  expect((await remove(mine)).status).toBe(200);
  expect(await sound()).toMatchObject({ use: [] });
  expect(await ids()).not.toContain(mine);
  expect(readdirSync(join(s.config.data, 'bin')).some((n) => n.endsWith('By hand.wav'))).toBe(true);
  // Another file of that name is not taken for the one that was there.
  await send('By hand.wav', readFileSync(join(dir, 'music', sample, 'sample.wav')));
  expect((await choose(mine)).status).toBe(422);
}, 40_000);
