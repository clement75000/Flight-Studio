import type { FlightSummary, Job, JobKind, LandingStep, Recording } from '@flight-studio/core';
import { day } from '../shared/format';

export const FAILED: Partial<Record<JobKind, string>> = {
  import: 'What came with the cut could not be prepared',
  prepare: 'The footage could not be prepared',
  charts: 'The charts were not found',
  cut: 'The first cut was not made',
  note: 'The note was not answered',
  critic: 'The critic did not answer',
  render: 'The film was not rendered',
  publish: 'The publish kit was not made',
  pictures: 'The pictures were not made',
  style: 'No house style was suggested',
  shorts: 'The Shorts were not suggested',
  highlight: 'The highlight was not suggested',
  opener: 'No shots were chosen for the opening',
  short: 'The video was not made',
  effects: 'No sounds were suggested',
  narrate: 'No narration was written',
  voice: 'The voice was not made',
  music: 'No music was suggested',
  samples: 'The samples were not composed',
  search: 'No free music was found',
};
const STAGE: Record<FlightSummary['stage'], string> = {
  empty: 'Nothing recorded yet',
  recorded: 'Not prepared yet',
  ready: 'Ready for a first cut',
  cut: 'Go on with the cut',
  rendered: 'Next: the publish kit',
  published: 'Publish kit ready',
};
/** What the key says that leads there. */
const GO: Record<FlightSummary['stage'], string> = {
  empty: 'Open the flight',
  recorded: 'Open the flight',
  ready: 'Make a first cut',
  cut: 'Open the cut',
  rendered: 'Go to Publish',
  published: 'Open the publish kit',
};
const PAGE: Record<FlightSummary['stage'], string> = {
  empty: '',
  recorded: '',
  ready: '',
  cut: '/cut',
  rendered: '/publish',
  published: '/publish',
};
const on = (j: Job) => j.state === 'running' || j.state === 'waiting';

export interface Next {
  readonly text: string;
  /** What the key that leads there says. */
  readonly go: string;
  /** The page of the flight it leads to. */
  readonly page: string;
  /** Whether it is the user's turn: Claude proposes something, something went wrong, or there is something new. */
  readonly turn: '' | 'pencil' | 'wrong' | 'new';
  readonly job: Job | null;
  /** It is being recorded now. */
  readonly live?: true;
}
const LIVE: readonly Recording['state'][] = ['starting', 'recording', 'finishing'];
export const isLive = (r: Recording | null | undefined): r is Recording =>
  Boolean(r && LIVE.includes(r.state));
/** What comes next for a flight, in a few words. What waits for the user goes before what runs by itself. */
export function next(
  f: FlightSummary,
  jobs: readonly Job[],
  recording: Recording | null = null,
): Next {
  if (isLive(recording) && recording.flight === f.id)
    return {
      text: 'Recording now',
      go: 'Go to the recording',
      page: '',
      turn: '',
      job: null,
      live: true,
    };
  const job = jobs.findLast((j) => j.flight === f.id && j.kind !== 'chat') ?? null;
  const is = (
    text: string,
    page: string,
    turn: Next['turn'],
    { at = null, go = GO[f.stage] }: { at?: Job | null; go?: string } = {},
  ): Next => ({ text, go, page, turn, job: at });
  if (job && on(job)) return is(job.text || 'Waiting for its turn', PAGE[f.stage], '', { at: job });
  if (job?.state === 'failed')
    return is(FAILED[job.kind] ?? 'Something went wrong', PAGE[f.stage], 'wrong', {
      go: 'See what went wrong',
    });
  if (f.changes)
    return is(
      f.changes === 1 ? '1 change to look at' : `${f.changes} changes to look at`,
      f.changesOn,
      'pencil',
      {
        go:
          f.changesOn === '/cut'
            ? 'Watch the cut'
            : f.changesOn === '/shorts'
              ? 'Open the Shorts'
              : 'Open the highlight',
      },
    );
  if (f.fresh && f.stage === 'rendered')
    return is('A film is waiting', '/publish', 'new', { go: 'Watch the film' });
  if (f.fresh) return is('A first cut is waiting', '/cut', 'new', { go: 'Watch the cut' });
  // Only a cut needs them: a film is posted without.
  if (f.freed && !['rendered', 'published'].includes(f.stage))
    return is('Make its editing files again first', PAGE[f.stage], '', { go: 'Open the flight' });
  if (f.held && f.stage === 'ready')
    return is('Claude did not start by itself', '', 'wrong', { go: 'See why' });
  return is(STAGE[f.stage], PAGE[f.stage], '');
}

export interface Listed {
  readonly f: FlightSummary;
  readonly n: Next;
}
const atWork = ({ n }: Listed) => (n.live ? 2 : n.job ? 1 : 0);
/** The flights by what they ask of the user. What is at work now goes first in its group. */
export function sorted(
  flights: readonly FlightSummary[],
  jobs: readonly Job[],
  r?: Recording | null,
) {
  const all = flights.map((f): Listed => ({ f, n: next(f, jobs, r) }));
  const place = ({ f, n }: Listed) =>
    n.turn
      ? 'turn'
      : n.job || n.live
        ? 'going'
        : f.stage === 'empty'
          ? 'empty'
          : f.stage === 'published'
            ? 'done'
            : 'going';
  const of = (p: ReturnType<typeof place>) => all.filter((x) => place(x) === p);
  const going = of('going');
  return {
    turn: of('turn'),
    going: going.toSorted((a, b) => atWork(b) - atWork(a)),
    done: of('done'),
    empty: of('empty'),
  };
}

const LETTERS: Readonly<Record<string, string>> = {
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  ð: 'd',
  ł: 'l',
};
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[øæœßðł]/g, (c) => LETTERS[c] ?? c);
/** Whether every word is in the flight's name or date, however its letters are typed. */
export function found(f: FlightSummary, words: string): boolean {
  const text = plain(`${f.title} ${day(f.at)}`);
  return plain(words)
    .split(/\s+/)
    .every((w) => text.includes(w));
}

export interface Landed {
  readonly name: string;
  readonly state: 'done' | 'now' | 'next' | 'failed' | 'stopped';
  readonly job: Job | null;
}
/** What happens after a landing, step by step. Steps that nobody asked for are not there. */
export function landed(f: FlightSummary, jobs: readonly Job[]): Landed[] {
  const last = (kind: JobKind) =>
    jobs.findLast((j) => j.flight === f.id && j.kind === kind) ?? null;
  const step = (name: string, kind: JobKind, done: boolean): Landed => {
    const job = last(kind);
    const state =
      job && on(job)
        ? 'now'
        : done
          ? 'done'
          : job?.state === 'failed' || job?.state === 'stopped'
            ? job.state
            : 'next';
    return { name, state, job };
  };
  const hasCut = ['cut', 'rendered', 'published'].includes(f.stage);
  const waits = (kind: LandingStep) => f.landing.includes(kind) || last(kind) !== null;
  return [
    step('Preparing the footage', 'prepare', !['empty', 'recorded'].includes(f.stage)),
    ...(waits('charts')
      ? [step('Finding the charts', 'charts', last('charts')?.state === 'done')]
      : []),
    ...(waits('cut') ? [step('First cut by Claude', 'cut', hasCut)] : []),
    ...(waits('critic')
      ? [step('A critic’s changes', 'critic', last('critic')?.state === 'done')]
      : []),
    ...(waits('render')
      ? [step('Rendering the film', 'render', ['rendered', 'published'].includes(f.stage))]
      : []),
  ];
}
