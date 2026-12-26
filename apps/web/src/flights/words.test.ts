import { describe, expect, it } from 'vitest';
import type { FlightSummary, Job, JobKind } from '@flight-studio/core';
import { landed, next } from './words';

const flight = (o: Partial<FlightSummary> = {}): FlightSummary => ({
  id: 'f',
  title: 'F',
  at: 0,
  seconds: 60,
  stage: 'cut',
  poster: null,
  origin: null,
  freed: 0,
  landing: [],
  held: '',
  fresh: false,
  changes: 0,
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
      page: '/cut',
      turn: 'pencil',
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
  expect(states(flight({ stage: 'ready' }), [])).toEqual(['done']);
  // One that was stopped does not come next by itself.
  expect(states(flight({ stage: 'recorded' }), [job('prepare', 'stopped')])).toEqual(['stopped']);
});
