import { useState } from 'react';
import { NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import type { FlightView, Job, JobKind } from '@flight-studio/core';
import { useClaude, usePanel, waitKey } from '../chat/state';
import {
  blocks,
  call,
  flightUrl,
  isOn,
  keys,
  queries,
  useDo,
  useFlight,
  useJob,
} from '../shared/api';
import { dollars } from '../shared/format';
import { errorText, Key, Trouble, Working } from '../shared/ui';
import { MakeAgain } from '../storage/MakeAgain';

const FAILED: Partial<Record<JobKind, string>> = {
  import: 'What came with the cut could not be prepared',
  prepare: 'The footage could not be prepared',
  cut: 'The first cut was not made',
  note: 'The note was not answered',
  critic: 'The critic did not answer',
  render: 'The film was not rendered',
  publish: 'The publish kit was not made',
};
export const useView = (): FlightView => useOutletContext<FlightView>();

export function FlightFrame() {
  const { id = '' } = useParams();
  const { data, error } = useFlight(id);
  const job = useJob(id);
  const claude = usePanel(id);
  if (blocks(error, data))
    return (
      <main className="page">
        <Trouble>{errorText(error)}</Trouble>
      </main>
    );
  if (!data) return null;
  const to = `/flight/${encodeURIComponent(id)}`;
  return (
    <main className="flight">
      <div className="flight-bar">
        <Title key={data.title} v={data} />
        <nav aria-label="Flight">
          <NavLink to={to} end>
            Log
          </NavLink>
          <NavLink to={`${to}/cut`}>Cut</NavLink>
          <NavLink to={`${to}/publish`}>Publish</NavLink>
        </nav>
        <Cost v={data} />
      </div>
      {isOn(job) && job && (
        <Working job={job}>
          {job.chat && (
            <Key
              onClick={() => {
                const { talk, turnTo } = useClaude.getState();
                if (job.chat) talk(id, job.chat);
                turnTo('talk', waitKey(id, data));
                claude.show(true);
              }}
            >
              Follow it
            </Key>
          )}
        </Working>
      )}
      {job?.state === 'failed' && <Failure key={job.id} job={job} />}
      {data.freed > 0 && <MakeAgain id={id} bytes={data.freed} />}
      <Outlet context={data} />
    </main>
  );
}

function Title({ v }: { v: FlightView }) {
  const [title, setTitle] = useState(v.title);
  const save = () => {
    const next = title.trim();
    if (!next) {
      setTitle(v.title);
      return;
    }
    if (next !== v.title)
      void call('PATCH', flightUrl(v.id), { title: next }).then(
        () =>
          Promise.all([
            queries.invalidateQueries({ queryKey: keys.flight(v.id) }),
            queries.invalidateQueries({ queryKey: keys.flights }),
          ]),
        () => {
          setTitle(v.title);
        },
      );
  };
  return (
    <h1>
      <input
        className="title"
        aria-label="Name of the flight"
        value={title}
        maxLength={80}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </h1>
  );
}

function Failure({ job }: { job: Job }) {
  const [hidden, setHidden] = useState(false);
  const again = useDo(job.flight);
  if (hidden) return null;
  const canRetry = !['note', 'cut'].includes(job.kind);
  return (
    <Trouble
      action={
        <div className="row">
          {canRetry && (
            <Key
              onClick={() => {
                again.mutate({ kind: job.kind === 'import' ? 'prepare' : job.kind });
              }}
            >
              Try again
            </Key>
          )}
          <Key
            look="quiet"
            onClick={() => {
              setHidden(true);
            }}
          >
            Close
          </Key>
        </div>
      }
    >
      <strong>{FAILED[job.kind] ?? 'It did not work'}</strong>
      <p className="lines">{job.error}</p>
    </Trouble>
  );
}

function Cost({ v }: { v: FlightView }) {
  if (v.spent.requests === 0) return <span className="cost" />;
  return (
    <details className="cost">
      <summary>
        Claude <span className="time">{dollars(v.spent.cost)}</span>
      </summary>
      <div className="pop">
        <p className="quiet">
          Estimated at API prices. With a Claude plan, this counts toward your plan’s limits
          instead.
        </p>
        <table>
          <thead>
            <tr>
              <th>For</th>
              <th>Model</th>
              <th>Tokens</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {v.spent.rows.map((r, i) => (
              <tr key={i}>
                <td>{r.what}</td>
                <td>{r.model.replace('claude-', '')}</td>
                <td className="time">{r.tokens.toLocaleString('en-US')}</td>
                <td className="time">{dollars(r.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
