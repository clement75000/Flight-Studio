import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  applyOp,
  patchClip,
  type Cut,
  type LandingStep,
  type Recording,
} from '@flight-studio/core';
import { TestServer, until } from './testing';

const s = new TestServer();
s.byItself = 'critic';
const log = join(s.tmp, 'asked.jsonl');
beforeAll(async () => {
  process.env['FAKE_LOG'] = log;
  await s.start();
});
beforeEach(() => {
  writeFileSync(log, '');
  Reflect.deleteProperty(process.env, 'FAKE_SIGNED_OUT');
});
afterAll(async () => {
  Reflect.deleteProperty(process.env, 'FAKE_LOG');
  Reflect.deleteProperty(process.env, 'FAKE_SIGNED_OUT');
  await s.clear();
});

const asked = () =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args: string[]; text: string });
const kinds = (id: string) => s.jobs.list.filter((j) => j.flight === id).map((j) => j.kind);
/** Nothing waits or runs any more. */
const quiet = (id: string) => until(() => !s.jobs.working(id) && s.jobs.list.length > 0);
let flight = '';

it('makes the cut and the critique by itself, with what the pilot said', async () => {
  const rec = (
    await s.call<Recording>('POST', '/api/record/start', {
      mode: 'game',
      title: 'Lisbon to Madeira',
      brief: 'My first landing in Madeira',
      format: 'scenic-hop',
    })
  ).body;
  flight = rec.flight;
  await until(() => s.recordings.now?.state === 'recording' && s.recordings.now.bytes > 0);
  await new Promise((r) => setTimeout(r, 7000));
  await s.call('POST', '/api/record/stop', {});
  const v = await until(async () => {
    const x = await s.view(flight);
    return x.critique && !s.jobs.working(flight) && x;
  }, 100_000);
  expect(kinds(flight)).toEqual(['prepare', 'cut', 'critic']);
  expect(v).toMatchObject({ fresh: true, landing: [], held: '', changes: 1 });
  expect(v.brief).toBe('My first landing in Madeira');
  const [first, , critic] = asked();
  expect(first?.text).toContain('The pilot asks: My first landing in Madeira');
  expect(first?.text).toContain('unless the format below says another length');
  expect(first?.text).toContain('A short flight for the views, 3 to 5 minutes.');
  expect(critic?.text).toContain('THE FORMAT OF THIS FILM');
  // The critic looks at the film itself, and may do nothing but look.
  expect(critic?.text).toContain('studio/sheets/_film-1.jpg');
  expect(critic?.args[critic.args.indexOf('--tools') + 1]).toBe('Read');
  expect(existsSync(join(v.folder, 'studio', 'sheets', '_film-1.jpg'))).toBe(true);
  // What it would mend waits: the film is as it was.
  expect(v.proposal?.ops).toMatchObject([{ op: 'change', clip: 'c2' }]);
  expect(v.cut?.clips[1]?.title).toBe('Rotation');
}, 150_000);

it('is seen once, and never made again over a cut that is there', async () => {
  await s.call('POST', `/api/flights/${flight}/seen`, {});
  expect((await s.view(flight)).fresh).toBe(false);
  const before = await s.view(flight);
  s.landing.ended({ ...s.recordings.now!, test: false, state: 'done' });
  await quiet(flight);
  expect(asked()).toEqual([]);
  expect((await s.view(flight)).revision).toBe(before.revision);
});

it('keeps what was accepted and rejected, and learns from it when asked', async () => {
  await s.run(flight, 'note', 'Shorter taxi');
  const { proposal } = await s.view(flight);
  expect(proposal?.ops).toHaveLength(2);
  // As the page does: it changes the cut itself, and says what was taken.
  const save = async (to: (cut: Cut) => Cut) => {
    const { cut, revision } = await s.view(flight);
    const answer = await s.call('PUT', `/api/flights/${flight}/cut`, { cut: to(cut!), revision });
    expect(answer.status).toBe(200);
  };
  await save((cut) => applyOp(cut, proposal!.ops[0]!));
  await s.call('POST', `/api/flights/${flight}/proposal/decide`, { accepted: [0] });
  let v = await s.view(flight);
  expect(v).toMatchObject({ proposal: null, choices: 2, styleOffer: null });
  // What the user changes themselves counts too.
  await save((cut) => patchClip(cut, cut.clips.at(-1)!.id, { title: 'Low over the bay' }));
  expect((await s.view(flight)).choices).toBe(3);
  expect((await s.run(flight, 'style')).error).toBe('');
  const text = asked().at(-1)?.text ?? '';
  expect(text).toContain('ASKED FOR: "Shorter taxi"');
  expect(text).toMatch(/ACCEPTED: .*\n- REJECTED: /);
  expect(text).toMatch(/CHANGED BY HAND: .*Low over the bay/);
  v = await s.view(flight);
  expect(v.choices).toBe(0);
  expect(v.styleOffer?.style).toContain('Keep the taxi short.');
  expect(s.config.settings.style).toBe('');
  await s.call('POST', `/api/flights/${flight}/style`, { style: 'Keep the taxi short.' });
  expect((await s.view(flight)).styleOffer).toBeNull();
  await s.run(flight, 'critic');
  expect(asked().at(-1)?.text).toContain('HOUSE STYLE, for every film of theirs');
  // Nothing left to learn: Claude is not asked.
  expect((await s.run(flight, 'style')).state).toBe('failed');
}, 40_000);

it('brings back what was rejected, as if it had not been', async () => {
  const url = `/api/flights/${flight}/proposal`;
  await s.run(flight, 'note', 'Shorter taxi');
  const { proposal, choices } = await s.view(flight);
  // While it waits there is nothing to bring back.
  expect((await s.call('POST', `${url}/back`)).status).toBe(409);
  await s.call('POST', `${url}/decide`, { accepted: [] });
  expect(await s.view(flight)).toMatchObject({
    proposal: null,
    choices: choices + proposal!.ops.length,
  });
  expect((await s.call('POST', `${url}/back`)).status).toBe(200);
  expect(await s.view(flight)).toMatchObject({ proposal, choices });
  // Another proposal, or taking some of it, ends that.
  await s.call('POST', `${url}/decide`, { accepted: [] });
  await s.run(flight, 'note', 'Shorter taxi');
  await s.call('POST', `${url}/decide`, { accepted: [0] });
  expect((await s.call('POST', `${url}/back`)).status).toBe(409);
}, 40_000);

/** The same flight, prepared and without a cut, as after a landing. */
const landed = (steps: LandingStep[]) => {
  const dir = s.flights.folder(flight);
  for (const f of ['edl.json', 'studio/critique.json', 'studio/proposal.json'])
    rmSync(join(dir, f), { force: true });
  s.flights.setMeta(flight, { landing: steps, held: '' });
};

it('goes on after a restart, one step at a time', async () => {
  landed(['cut', 'critic']);
  s.landing.resume();
  await until(async () => (await s.view(flight)).critique !== null, 30_000);
  await quiet(flight);
  expect(s.flights.meta(flight).landing).toEqual([]);
}, 40_000);

it('does not ask again for a cut that was cut short', async () => {
  // As a crash leaves it: the cut was taken off the list before Claude was asked.
  landed(['critic']);
  s.landing.resume();
  await until(() => s.flights.meta(flight).landing.length === 0);
  expect(asked()).toEqual([]);
});

it('stops for good when the user stops it', async () => {
  landed(['cut', 'critic']);
  s.landing.resume();
  const job = await until(() =>
    s.jobs.list.find((j) => j.kind === 'cut' && ['waiting', 'running'].includes(j.state)),
  );
  await s.call('POST', `/api/jobs/${job.id}/stop`, {});
  await quiet(flight);
  expect(s.flights.meta(flight).landing).toEqual([]);
  expect((await s.view(flight)).critique).toBeNull();
});

it('says why it holds back, and still does what is asked', async () => {
  landed(['cut', 'critic']);
  process.env['FAKE_SIGNED_OUT'] = '1';
  s.landing.resume();
  await until(async () => (await s.view(flight)).held.includes('not signed in'));
  Reflect.deleteProperty(process.env, 'FAKE_SIGNED_OUT');
  landed(['cut', 'critic']);
  s.config.save({ monthly: 1 });
  s.landing.resume();
  await until(async () => (await s.view(flight)).held.includes('amount for this month'));
  expect(asked()).toEqual([]);
  expect((await s.run(flight, 'cut', 'Calm')).error).toBe('');
  expect(await s.view(flight)).toMatchObject({ held: '', fresh: false, brief: 'Calm' });
  expect(s.jobs.list.filter((j) => j.state === 'waiting')).toEqual([]);
}, 30_000);

it('a test, and a recording that broke off, ask nothing of Claude', async () => {
  landed([]);
  const r = { ...s.recordings.now!, flight };
  s.landing.ended({ ...r, test: true, state: 'done' });
  expect(s.flights.meta(flight).landing).toEqual([]);
  s.landing.ended({ ...r, test: false, state: 'failed' });
  await quiet(flight);
  expect(asked()).toEqual([]);
});

it('keeps the format a film was made with, and takes another when a cut is asked for', async () => {
  const hop = (await s.view(flight)).format!;
  expect(hop.name).toBe('Scenic hop');
  const kept = await s.call<{ id: string }>('POST', '/api/formats', {
    name: 'Night flight',
    text: 'Only the lights below.',
  });
  expect(kept.status).toBe(200);
  const twice = await s.call('POST', '/api/formats', { name: 'night flight', text: 'Again.' });
  expect(twice.status).toBe(409);
  // Removed from the settings, it stays with the flight that has it.
  const formats = s.config.settings.formats.filter((f) => f.id !== hop.id);
  await s.call('PUT', '/api/settings', { formats });
  expect((await s.view(flight)).format).toEqual(hop);
  const cut = (format?: string | null) =>
    s.call('POST', `/api/flights/${flight}/do/cut`, { text: '', format });
  expect((await cut('gone')).status).toBe(404);
  for (const [chosen, name] of [
    [undefined, 'Scenic hop'],
    [hop.id, 'Scenic hop'],
    [kept.body.id, 'Night flight'],
    [null, undefined],
  ] as const) {
    expect((await cut(chosen)).status).toBe(200);
    expect((await s.view(flight)).format?.name).toBe(name);
    await until(() => !s.jobs.working(flight));
  }
  expect(asked().at(-1)?.text).not.toContain('THE FORMAT OF THIS FILM');
}, 60_000);

it('goes from the footage to the finished film with one button', async () => {
  landed([]);
  s.flights.setMeta(flight, { landing: [], held: '', fresh: false });
  const n = s.jobs.list.length;
  const done = () => s.jobs.list.slice(n).filter((j) => j.flight === flight);
  expect((await s.call('POST', `/api/flights/${flight}/do/cut`, { film: true })).status).toBe(200);
  await until(() => done().length === 2 && !s.jobs.working(flight), 60_000);
  expect(done().map((j) => [j.kind, j.state, j.error])).toEqual([
    ['cut', 'done', ''],
    ['render', 'done', ''],
  ]);
  const v = await s.view(flight);
  expect(v).toMatchObject({ landing: [], fresh: true, stage: 'rendered', proposal: null });
  expect(v.films[0]).toMatchObject({ file: 'final.mp4', current: true });

  // After a restart between the two, only the film is left to make: Claude is not asked again.
  writeFileSync(log, '');
  s.flights.setMeta(flight, { landing: ['render'] });
  s.landing.resume();
  await until(() => done().length === 3 && !s.jobs.working(flight), 60_000);
  expect(done()[2]).toMatchObject({ kind: 'render', state: 'done' });
  expect(asked()).toEqual([]);
  // And without a cut there is nothing to render.
  landed(['render']);
  s.landing.resume();
  await until(() => s.flights.meta(flight).landing.length === 0);
  expect(done()).toHaveLength(3);
}, 150_000);
