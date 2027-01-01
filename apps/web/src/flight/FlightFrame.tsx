import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useMatch, useOutletContext, useParams } from 'react-router';
import type { FlightView, Job, JobKind } from '@flight-studio/core';
import { useClaude, usePanel, waitKey } from '../chat/state';
import { FAILED } from '../flights/words';
import {
  ApiError,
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
import { skyline } from '../shared/sky';
import { useSlots } from '../shared/slots';
import { errorText, Key, Trouble, Working } from '../shared/ui';
import { MakeAgain } from '../storage/MakeAgain';
import { Usual } from '../usage/Usual';
import { whatNow } from './log';
import { Icon } from '../shared/Icon';

/** What a request is called in the list of costs. */
const COSTS: Partial<Record<JobKind, string>> = {
  critic: 'Critic',
  music: 'Music',
  narrate: 'Narration',
  effects: 'Sound effects',
  shorts: 'Shorts',
  highlight: 'Highlight',
  opener: 'Opening',
  charts: 'Charts',
  publish: 'Publish kit',
  style: 'House style',
};

export const useView = (): FlightView => useOutletContext<FlightView>();

export function FlightFrame() {
  const { id = '' } = useParams();
  const { data, error, refetch, isFetching } = useFlight(id);
  const job = useJob(id);
  const claude = usePanel(id);
  if (blocks(error, data))
    return (
      <main className="page">
        <Trouble
          action={
            <div className="row">
              {!(error instanceof ApiError && error.status === 404) && (
                <Key
                  icon="refresh"
                  disabled={isFetching}
                  onClick={() => {
                    void refetch();
                  }}
                >
                  Try again
                </Key>
              )}
              <Link className="key" to="/">
                <Icon name="film" />
                All flights
              </Link>
            </div>
          }
        >
          {errorText(error)}
        </Trouble>
      </main>
    );
  if (!data) return null;
  return (
    <main className="flight">
      <Head key={id} v={data} />
      {isOn(job) && job && (
        <Working key={job.id} job={job}>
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
      {job?.state === 'failed' && <Failure key={job.id} job={job} v={data} />}
      {data.freed > 0 && <MakeAgain id={id} bytes={data.freed} />}
      <Outlet context={data} />
    </main>
  );
}

/** The name of the flight, its pages, and what Claude cost: in the top bar where it has room, else under it. */
function Head({ v }: { v: FlightView }) {
  /** What is typed and not saved yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (title: string) => call('PATCH', flightUrl(v.id), { title }),
    onSuccess: async (_, title) => {
      await Promise.all(
        [keys.flight(v.id), keys.flights].map((queryKey) =>
          queries.invalidateQueries({ queryKey }),
        ),
      );
      setTyped((now) => (now?.trim() === title ? null : now));
    },
  });
  const drop = () => {
    setTyped(null);
    save.reset();
  };
  const keep = () => {
    const next = typed?.trim();
    if (!next || next === v.title) drop();
    else save.mutate(next);
  };
  const { bar: slot } = useSlots();
  const to = `/flight/${encodeURIComponent(v.id)}`;
  const bar = (
    <div className="flight-bar">
      {v.outline.length > 1 && (
        <span
          className="bar-shape"
          style={{ clipPath: skyline(v.outline, 0.08) }}
          aria-hidden="true"
        />
      )}
      <h1>
        <input
          className="title display"
          aria-label="Name of the flight"
          value={typed ?? v.title}
          maxLength={80}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
          onBlur={() => {
            if (typed !== null) keep();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') drop();
          }}
        />
        <Icon name="pen" />
      </h1>
      <nav aria-label="Flight">
        <NavLink to={to} end>
          <Icon name="list" />
          Log
        </NavLink>
        <NavLink to={`${to}/charts`}>
          <Icon name="chart" />
          Charts
        </NavLink>
        <NavLink to={`${to}/cut`}>
          <Icon name="scissors" />
          Cut
        </NavLink>
        <NavLink to={`${to}/sound`}>
          <Icon name="music" />
          Sound
        </NavLink>
        <NavLink to={`${to}/shorts`}>
          <Icon name="shorts" />
          Shorts
        </NavLink>
        <NavLink to={`${to}/publish`}>
          <Icon name="upload" />
          Publish
        </NavLink>
      </nav>
      <Cost v={v} />
      <span className="only-spoken" role="status">
        {save.isSuccess && typed === null ? 'Name saved' : ''}
      </span>
    </div>
  );
  return (
    <>
      {slot ? createPortal(bar, slot) : bar}
      {save.error && (
        <Trouble
          action={
            <div className="row">
              <Key icon="refresh" disabled={save.isPending} onClick={keep}>
                Try again
              </Key>
              <Key look="quiet" onClick={drop}>
                Keep the old name
              </Key>
            </div>
          }
        >
          <strong>The new name is not saved</strong>
          <p>{errorText(save.error)}</p>
        </Trouble>
      )}
    </>
  );
}

function Failure({ job, v }: { job: Job; v: FlightView }) {
  const [hidden, setHidden] = useState(false);
  const again = useDo(job.flight);
  const onLog = useMatch('/flight/:id') !== null;
  if (hidden) return null;
  // The log has the key itself while footage waits to be prepared.
  const there = onLog && v.takes.some((t) => !t.ready && !t.freed);
  const footage = job.kind === 'import' || job.kind === 'prepare';
  const canRetry =
    ![
      'note',
      'cut',
      'music',
      'samples',
      'search',
      'effects',
      'narrate',
      'voice',
      'shorts',
      'highlight',
      'opener',
      'short',
      'charts',
      'pictures',
    ].includes(job.kind) && !(footage && there);
  const now = whatNow(job, v);
  const costs = COSTS[job.kind];
  return (
    <Trouble
      action={
        <div className="row">
          {canRetry && (
            <Key
              disabled={again.isPending}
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
      {now && <p>{now}</p>}
      {costs && <Usual of={[{ kind: costs, name: 'Another try' }]} />}
      {again.error && (
        <p>
          <strong>It did not start again.</strong> {errorText(again.error)}
        </p>
      )}
    </Trouble>
  );
}

function Cost({ v }: { v: FlightView }) {
  if (v.spent.requests === 0) return null;
  return (
    <details className="cost">
      <summary>
        Cost <span className="time">{dollars(v.spent.cost)}</span>
      </summary>
      <div className="pop">
        <p className="quiet">
          What Claude did for this flight, estimated at API prices. With a Claude plan, this counts
          toward your plan’s limits instead.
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
