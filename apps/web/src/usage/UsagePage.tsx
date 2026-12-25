import './usage.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  modelName,
  PERIODS,
  type Period,
  type UsageGroup,
  type UsageReport,
  type UsageRequest,
  type UsageTotal,
} from '@flight-studio/core';
import { call, keys } from '../shared/api';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { Days } from './Days';
import { Limits } from './Limits';
import { MonthWarning } from './Usual';
import { count, moment, money, PERIOD, requests, short } from './words';

export function UsagePage() {
  const [period, setPeriod] = useState<Period>('month');
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...keys.usage, period],
    queryFn: () => call<UsageReport>('GET', `/api/usage?period=${period}`),
    placeholderData: keepPreviousData,
  });
  return (
    <main className="page">
      <h1>Usage</h1>
      <div className="tabs" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === period}
            onClick={() => {
              setPeriod(p);
            }}
          >
            {PERIOD[p]}
          </button>
        ))}
      </div>
      {error && <Trouble>{errorText(error)}</Trouble>}
      {data && (
        <>
          <MonthWarning month={data.month} />
          <div
            className={`usage ${isPlaceholderData ? 'waiting' : ''}`}
            aria-busy={isPlaceholderData}
          >
            <div className="usage-top">
              <div className="stack">
                <Total total={data.total} period={data.period} />
                {data.bars.length > 1 && data.total.requests > 0 && (
                  <Days key={data.period} bars={data.bars} step={data.step} />
                )}
              </div>
              <Limits limits={data.limits} month={data.month} />
            </div>
            {data.total.requests > 0 && <Details key={data.period} data={data} />}
          </div>
          <p className="quiet">
            This counts the requests of the flights in your flights folder. A flight you delete
            takes its numbers with it. A request you stop is not counted: Claude Code tells what it
            used only at the end.
          </p>
        </>
      )}
    </main>
  );
}

function Total({ total: t, period }: { total: UsageTotal; period: Period }) {
  const { split } = t;
  return (
    <Panel title={PERIOD[period]}>
      {t.requests === 0 ? (
        <p>Nothing was asked of Claude{period === 'all' ? ' yet' : ' in this time'}.</p>
      ) : (
        <>
          <dl className="figures">
            <div>
              <dt>Estimated cost</dt>
              <dd>{money(t.cost)}</dd>
            </div>
            <div>
              <dt>Tokens</dt>
              <dd>{short(t.tokens)}</dd>
            </div>
            <div>
              <dt>Requests</dt>
              <dd>{count(t.requests)}</dd>
            </div>
          </dl>
          <dl className="figures split" aria-label="Tokens by sort">
            {[
              ['Input', split.in],
              ['Output', split.out],
              ['Cache read', split.read],
              ['Cache write', split.write],
              ...(t.unsplit > 0 ? [['Not split', t.unsplit] as const] : []),
            ].map(([name, n]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="time">{count(Number(n))}</dd>
              </div>
            ))}
          </dl>
          {t.unsplit > 0 && (
            <p className="quiet">
              Not split: older requests, for which only the total was written down.
            </p>
          )}
        </>
      )}
      <p className="quiet">
        Costs are estimates at API prices. With a Claude subscription, this use counts against your
        plan rather than being billed.
      </p>
    </Panel>
  );
}

function Details({ data }: { data: UsageReport }) {
  return (
    <>
      <div className="groups">
        <Groups title="By flight" rows={data.flights} flights />
        <Groups title="By kind of request" rows={data.kinds} />
        <Groups title="By model" rows={data.models} />
      </div>
      <Requests list={data.requests} of={data.total.requests} />
    </>
  );
}

const FEW = 8;
function Groups({
  title,
  rows,
  flights = false,
}: {
  title: string;
  rows: readonly UsageGroup[];
  flights?: boolean;
}) {
  const [whole, setWhole] = useState(false);
  return (
    <Panel title={title}>
      <table className="numbers" aria-label={title}>
        <thead>
          <tr>
            <th>Name</th>
            <th>Tokens</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {(whole ? rows : rows.slice(0, FEW)).map((g) => (
            <tr key={g.key}>
              <td>
                <Named
                  flight={flights && g.key ? g.key : null}
                  name={g.name}
                  under={requests(g.requests)}
                />
              </td>
              <td className="time">{short(g.tokens)}</td>
              <td className="time">{money(g.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!whole && rows.length > FEW && (
        <Key
          onClick={() => {
            setWhole(true);
          }}
        >
          Show all {rows.length}
        </Key>
      )}
    </Panel>
  );
}
/** A name over a quiet line; both lead to the flight, when there is one. */
function Named({ flight, name, under }: { flight: string | null; name: string; under: string }) {
  const lines = (
    <>
      <span>{name}</span>
      <span className="quiet">{under}</span>
    </>
  );
  return flight === null ? (
    <div className="named">{lines}</div>
  ) : (
    <Link className="named" to={`/flight/${encodeURIComponent(flight)}`}>
      {lines}
    </Link>
  );
}

const MORE = 10;
function Requests({ list, of }: { list: readonly UsageRequest[]; of: number }) {
  const [shown, setShown] = useState(MORE);
  return (
    <Panel title="Requests, newest first">
      <ul className="requests">
        {list.slice(0, shown).map((r) => (
          <li key={`${r.flight ?? ''} ${r.at} ${r.what}`}>
            <div>
              <strong>{r.what}</strong>
              <span className="quiet">{moment(r.at)}</span>
            </div>
            <Named flight={r.flight} name={r.title} under={r.models.map(modelName).join(' and ')} />
            <div className="sorts">
              <span className="time">{count(r.tokens)} tokens</span>
              <span className="quiet time">
                {r.unsplit > 0
                  ? 'not split'
                  : `${short(r.split.in)} in, ${short(r.split.out)} out, ${short(r.split.read)} cache read, ${short(r.split.write)} cache write`}
              </span>
            </div>
            <span className="time price">{money(r.cost)}</span>
          </li>
        ))}
      </ul>
      {shown < list.length && (
        <Key
          onClick={() => {
            setShown(shown + MORE * 2);
          }}
        >
          Show more
        </Key>
      )}
      {of > list.length && shown >= list.length && (
        <p className="quiet">
          These are the newest {list.length} of {count(of)}. All are in the totals.
        </p>
      )}
    </Panel>
  );
}
