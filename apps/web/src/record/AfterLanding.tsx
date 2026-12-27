import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { FlightSummary, Recording } from '@flight-studio/core';
import { landed, type Landed } from '../flights/words';
import { post, useAppState, useFlight } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { Icon } from '../shared/Icon';

const SIGN = { done: '✓', now: '…', next: '', failed: '!', stopped: '–' } as const;
const WORD = {
  done: 'Done',
  now: 'Now',
  next: 'Next',
  failed: 'Failed',
  stopped: 'Stopped',
} as const;

/** The last recording, and what the studio does with it by itself. */
export function AfterLanding({ r }: { r: Recording }) {
  const f = useFlight(r.flight).data;
  const jobs = useAppState().data?.jobs ?? [];
  const stop = useMutation({ mutationFn: (id: string) => post(`/api/jobs/${id}/stop`) });
  if (!f) return null;
  const to = `/flight/${encodeURIComponent(r.flight)}`;
  const steps = landed(f, jobs);
  const cut = ['cut', 'rendered', 'published'].includes(f.stage);
  const film = ['rendered', 'published'].includes(f.stage);
  const at = steps.find((s) => s.state === 'now')?.job;
  const failed = steps.find((s) => s.state === 'failed');
  const stopped = steps.some((s) => s.state === 'stopped');
  // One key stands out, and only while something waits for the user.
  const yours = !at && !cut && Boolean(failed ?? (stopped || f.held));
  return (
    <section className="panel after" aria-label="Your last recording">
      <header className="after-head">
        <div className="grow">
          <h2>{f.title}</h2>
          {(cut || !r.message) && (
            <p className="quiet" role="status">
              {says(f, cut, film, Boolean(at), stopped)}
            </p>
          )}
        </div>
        <div className="row">
          {at && (
            <Key
              icon="stop"
              disabled={stop.isPending}
              onClick={() => {
                stop.mutate(at.id);
              }}
            >
              Stop this work
            </Key>
          )}
          <Link className={`key ${yours ? 'main' : ''}`} to={to}>
            <Icon name="list" />
            Open the flight
          </Link>
          {cut && (
            <Link
              className={`key ${!film && (f.fresh || f.changes) ? 'main' : ''}`}
              to={`${to}/cut`}
            >
              <Icon name="scissors" />
              {film ? 'Open the cut' : 'Watch the cut'}
            </Link>
          )}
          {film && (
            <Link className={`key ${f.fresh ? 'main' : ''}`} to={`${to}/publish`}>
              <Icon name="play" />
              Watch the film
            </Link>
          )}
        </div>
      </header>
      {stop.error && <Trouble>{errorText(stop.error)}</Trouble>}
      {r.message && <Trouble>{r.message}</Trouble>}
      {steps.some((s) => s.state !== 'done') && (
        <ol className="steps" aria-label="What happens by itself">
          {steps.map((s) => (
            <Step key={s.name} s={s} />
          ))}
        </ol>
      )}
      {failed?.job?.error && <Trouble>{failed.job.error}</Trouble>}
      {f.held && !cut && <Trouble>{f.held}</Trouble>}
    </section>
  );
}

function says(
  f: FlightSummary,
  cut: boolean,
  film: boolean,
  busy: boolean,
  stopped: boolean,
): string {
  const is = !cut
    ? 'The recording is saved'
    : f.changes
      ? `The cut is ready, and ${f.changes === 1 ? '1 change waits' : `${f.changes} changes wait`} for you`
      : film
        ? 'The film is ready'
        : 'The cut is ready';
  if (busy) return `${is}. The rest goes by itself, you can leave this page.`;
  return stopped && !cut ? `${is}. You stopped the rest: go on from the flight.` : is;
}

function Step({ s }: { s: Landed }) {
  const { job } = s;
  return (
    <li className={s.state}>
      <span className="sign" role="img" aria-label={WORD[s.state]}>
        {SIGN[s.state]}
      </span>
      <div className="grow">
        <span>{s.name}</span>
        {s.state === 'now' && job && (
          <>
            <progress
              aria-label={s.name}
              {...(job.progress === null ? {} : { value: job.progress })}
            />
            <span className="quiet">{job.text || 'Waiting for its turn'}</span>
          </>
        )}
      </div>
    </li>
  );
}
