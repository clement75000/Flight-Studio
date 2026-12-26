import { Link } from 'react-router';
import type { Recording } from '@flight-studio/core';
import { landed, type Landed } from '../flights/words';
import { post, useAppState, useFlight } from '../shared/api';
import { Key, Trouble } from '../shared/ui';

const SIGN = { done: '✓', now: '…', next: '', failed: '!' } as const;
const WORD = { done: 'Done', now: 'Now', next: 'Next', failed: 'Failed' } as const;

/** The last recording, and what the studio does with it by itself. */
export function AfterLanding({ r }: { r: Recording }) {
  const f = useFlight(r.flight).data;
  const jobs = useAppState().data?.jobs ?? [];
  if (!f) return null;
  const to = `/flight/${encodeURIComponent(r.flight)}`;
  const steps = landed(f, jobs);
  const cut = ['cut', 'rendered', 'published'].includes(f.stage);
  const failed = steps.find((s) => s.state === 'failed');
  return (
    <section className="panel after" aria-label="Your last recording">
      <header className="after-head">
        <div className="grow">
          <h2>{f.title}</h2>
          {!r.message && (
            <p className="quiet">{cut ? 'The cut is ready' : 'The recording is saved'}</p>
          )}
        </div>
        <div className="row">
          <Link className="key" to={to}>
            Open the flight
          </Link>
          {cut && (
            <Link className="key main" to={`${to}/cut`}>
              Watch the cut
            </Link>
          )}
        </div>
      </header>
      {r.message && <Trouble>{r.message}</Trouble>}
      {steps.some((s) => s.state !== 'done') && (
        <ol className="steps" aria-label="What happens by itself">
          {steps.map((s) => (
            <Step key={s.name} s={s} />
          ))}
        </ol>
      )}
      {failed?.job?.error && <Trouble>{failed.job.error}</Trouble>}
      {f.held && !cut && <p>{f.held}</p>}
    </section>
  );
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
            <span className="quiet"> {job.text}</span>
            <progress
              aria-label={s.name}
              {...(job.progress === null ? {} : { value: job.progress })}
            />
          </>
        )}
      </div>
      {s.state === 'now' && job && (
        <Key
          aria-label={`Stop: ${s.name}`}
          onClick={() => {
            void post(`/api/jobs/${job.id}/stop`).catch(() => {});
          }}
        >
          Stop
        </Key>
      )}
    </li>
  );
}
