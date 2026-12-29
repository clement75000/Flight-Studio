import { describe, expect, it } from 'vitest';
import type { FlightSummary, Job, JobKind, Recording } from '@flight-studio/core';
import { found, landed, next, sorted } from './words';

const flight = (o: Partial<FlightSummary> = {}): FlightSummary => ({
  id: 'f',
  title: 'F',
  at: 0,
  seconds: 60,
  stage: 'cut',
  poster: null,
  outline: [],
  cover: null,
  origin: null,
  freed: 0,
  landing: [],
  held: '',
  fresh: false,
  changes: 0,
  changesOn: '/cut',
  ...o,
});
const job = (kind: JobKind, state: Job['state'], o: Partial<Job> = {}): Job => ({
  id: kind,
  flight: 'f',
  kind,
  state,
  text: '',
  progress: null,
  error: '',
  at: 0,
  ...o,
});

describe('what comes next for a flight', () => {
  it('says what waits for the user before what is only true', () => {
    expect(next(flight({ changes: 2, fresh: true }), [])).toMatchObject({
      text: '2 changes to look at',
      go: 'Watch the cut',
      page: '/cut',
      turn: 'pencil',
    });
    expect(next(flight({ changes: 1, changesOn: '/shorts' }), [])).toMatchObject({
      go: 'Open the Shorts',
      page: '/shorts',
    });
    expect(next(flight({ fresh: true }), []).turn).toBe('new');
    expect(next(flight({ stage: 'ready', held: 'why' }), []).turn).toBe('wrong');
    expect(next(flight({ stage: 'published' }), [])).toMatchObject({ page: '/publish', turn: '' });
  });
  it('shows the work of this flight alone, and only its last failure', () => {
    const now = job('cut', 'running', { text: 'Claude is thinking' });
    expect(next(flight({ changes: 1 }), [now])).toMatchObject({
      text: 'Claude is thinking',
      job: now,
    });
    expect(next(flight(), [{ ...now, flight: 'other' }]).job).toBeNull();
    expect(next(flight(), [job('render', 'failed')])).toMatchObject({
      text: 'The film was not rendered',
      turn: 'wrong',
    });
    expect(next(flight(), [job('render', 'failed'), job('render', 'done')]).turn).toBe('');
  });
});

describe('a long list of flights', () => {
  it('has what waits first, then what is at work, and what is posted last', () => {
    const list = [
      flight({ id: 'posted', stage: 'published', freed: 5e9 }),
      flight({ id: 'cut' }),
      flight({ id: 'freed', freed: 5e9 }),
      flight({ id: 'busy' }),
      flight({ id: 'live', stage: 'empty' }),
      flight({ id: 'empty', stage: 'empty' }),
      flight({ id: 'new', fresh: true }),
    ];
    const recording = { flight: 'live', state: 'recording' } as Recording;
    const s = sorted(list, [job('render', 'running', { flight: 'busy' })], recording);
    const ids = (l: typeof s.turn) => l.map(({ f }) => f.id);
    expect(ids(s.turn)).toEqual(['new']);
    expect(ids(s.going)).toEqual(['live', 'busy', 'cut', 'freed']);
    expect(ids(s.done)).toEqual(['posted']);
    expect(ids(s.empty)).toEqual(['empty']);
    // A film is posted without its editing files: only a cut asks for them.
    expect(s.done[0]?.n.text).toBe('Publish kit ready');
    expect(s.going[3]?.n.text).toBe('Make its editing files again first');
    expect(ids(sorted(list, [], { ...recording, state: 'done' }).empty)).toEqual(['live', 'empty']);
  });
  it('is searched by name and date, however the letters are typed', () => {
    const f = flight({ title: 'Ålesund to Svolvær', at: new Date(2026, 11, 20).getTime() });
    for (const words of ['alesund', 'SVOLVAER', 'svolvær 2026', ' to  ale ', ''])
      expect(found(f, words), words).toBe(true);
    expect(found(f, 'alesund 2025')).toBe(false);
  });
});

it('follows a landing, without the steps nobody asked for', () => {
  const states = (f: FlightSummary, jobs: Job[]) => landed(f, jobs).map((s) => s.state);
  expect(
    states(flight({ stage: 'recorded', landing: ['cut', 'critic'] }), [job('prepare', 'running')]),
  ).toEqual(['now', 'next', 'next']);
  expect(
    states(flight({ stage: 'ready', landing: ['critic'] }), [
      job('prepare', 'done'),
      job('cut', 'failed'),
    ]),
  ).toEqual(['done', 'failed', 'next']);
  expect(states(flight({ stage: 'cut' }), [job('cut', 'done'), job('critic', 'done')])).toEqual([
    'done',
    'done',
    'done',
  ]);
  // A film is made without charts too.
  expect(
    states(flight({ stage: 'ready', landing: ['critic'] }), [
      job('charts', 'failed'),
      job('cut', 'running'),
    ]),
  ).toEqual(['done', 'failed', 'now', 'next']);
  expect(states(flight({ stage: 'ready' }), [])).toEqual(['done']);
  // The finished film, without a critic.
  expect(
    states(flight({ stage: 'cut', landing: [] }), [job('cut', 'done'), job('render', 'running')]),
  ).toEqual(['done', 'done', 'now']);
  expect(next(flight({ stage: 'rendered', fresh: true }), [])).toMatchObject({
    text: 'A film is waiting',
    page: '/publish',
    turn: 'new',
  });
  // One that was stopped does not come next by itself.
  expect(states(flight({ stage: 'recorded' }), [job('prepare', 'stopped')])).toEqual(['stopped']);
});
