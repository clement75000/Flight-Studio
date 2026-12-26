import type { FlightSummary, Job, JobKind } from '@flight-studio/core';

export const FAILED: Partial<Record<JobKind, string>> = {
  import: 'What came with the cut could not be prepared',
  prepare: 'The footage could not be prepared',
  cut: 'The first cut was not made',
  note: 'The note was not answered',
  critic: 'The critic did not answer',
  render: 'The film was not rendered',
  publish: 'The publish kit was not made',
  style: 'No house style was suggested',
};
const STAGE: Record<FlightSummary['stage'], string> = {
  empty: 'Nothing recorded yet',
  recorded: 'Not prepared yet',
  ready: 'Ready for a first cut',
  cut: 'Being edited',
  rendered: 'Film rendered. Next: the publish kit',
  published: 'Publish kit ready',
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
  /** The page of the flight it leads to. */
  readonly page: string;
  /** Whether it is the user's turn: Claude proposes something, something went wrong, or there is something new. */
  readonly turn: '' | 'pencil' | 'wrong' | 'new';
  readonly job: Job | null;
}
/** What comes next for a flight, in a few words. What waits for the user goes before what runs by itself. */
export function next(f: FlightSummary, jobs: readonly Job[]): Next {
  const job = jobs.findLast((j) => j.flight === f.id && j.kind !== 'chat') ?? null;
  const is = (text: string, page: string, turn: Next['turn'], at: Job | null = null): Next => ({
    text,
    page,
    turn,
    job: at,
  });
  if (job && on(job)) return is(job.text || 'Waiting for its turn', PAGE[f.stage], '', job);
  if (job?.state === 'failed')
    return is(FAILED[job.kind] ?? 'Something went wrong', PAGE[f.stage], 'wrong');
  if (f.changes)
    return is(
      f.changes === 1 ? '1 change to look at' : `${f.changes} changes to look at`,
      '/cut',
      'pencil',
    );
  if (f.fresh) return is('A first cut is waiting', '/cut', 'new');
  if (f.freed) return is('Its editing files were removed', PAGE[f.stage], '');
  if (f.held && f.stage === 'ready') return is('Claude did not start by itself', '', 'wrong');
  return is(STAGE[f.stage], PAGE[f.stage], '');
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
  const waits = (kind: 'cut' | 'critic') => f.landing.includes(kind) || last(kind) !== null;
  return [
    step('Preparing the footage', 'prepare', !['empty', 'recorded'].includes(f.stage)),
    ...(waits('cut') ? [step('First cut by Claude', 'cut', hasCut)] : []),
    ...(waits('critic')
      ? [step('A critic’s changes', 'critic', last('critic')?.state === 'done')]
      : []),
  ];
}
