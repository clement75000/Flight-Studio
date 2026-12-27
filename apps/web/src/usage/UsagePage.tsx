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
import { call, keys, useNow } from '../shared/api';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { Days } from './Days';
import { Limits } from './Limits';
import { MonthWarning } from './Usual';
import { count, inWords, moment, money, nearlyFull, PERIOD, requests, short } from './words';
import { Icon } from '../shared/Icon';

export function UsagePage() {
  const [open, setOpen] = useTab(['used', 'requests', 'limits']);
  const now = useNow();
  const [period, setPeriod] = useState<Period>('month');
  const { data, error, isPlaceholderData, isFetching, refetch } = useQuery({
    queryKey: [...keys.usage, period],
    queryFn: () => call<UsageReport>('GET', `/api/usage?period=${period}`),
    placeholderData: keepPreviousData,
  });
  return (
    <main className="page">
      <h1>Usage</h1>
      {data && <MonthWarning month={data.month} />}
      <Tabs
        label="Usage"
        tabs={[
          { id: 'used', name: 'What was used', icon: 'bars' },
          { id: 'requests', name: 'Requests', icon: 'list' },
          {
            id: 'limits',
            icon: 'gauge',
            name: 'Limits',
            needs: data !== undefined && nearlyFull(data.limits, now) && 'nearly used up',
          },
        ]}
        open={open}
        onOpen={setOpen}
      />
      <p className="only-spoken" role="status">
        {data && !isPlaceholderData && `${PERIOD[data.period]}: ${inWords(data.total)}`}
      </p>
      {error && (
        <Trouble
          action={
            <Key icon="refresh" disabled={isFetching} onClick={() => void refetch()}>
              Try again
            </Key>
          }
        >
          {errorText(error)}
        </Trouble>
      )}
      {!data && !error && <p className="quiet">Adding up what Claude used</p>}
      {data && open === 'limits' && (
        <TabPanel id="limits">
          <Limits limits={data.limits} month={data.month} />
        </TabPanel>
      )}
      {data && open !== 'limits' && (
        <TabPanel key={open} id={open}>
          <div className="tabs periods" role="group" aria-label="Period">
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
          <div
            className={`stack usage ${isPlaceholderData ? 'waiting' : ''}`}
            aria-busy={isPlaceholderData}
          >
            {data.total.requests === 0 ? (
              <Nothing
                period={data.period}
                all={() => {
                  setPeriod('all');
                }}
              />
            ) : open === 'requests' ? (
              <Requests key={data.period} list={data.requests} of={data.total.requests} />
            ) : (
              <div className="two">
                <div className="stack">
                  <Total total={data.total} period={data.period} />
                  {data.bars.length > 1 && (
                    <Days key={data.period} bars={data.bars} step={data.step} />
                  )}
                </div>
                <Groups key={data.period} data={data} />
              </div>
            )}
          </div>
          <p className="quiet">
            This counts the requests of the flights in your flights folder. A flight you delete
            takes its numbers with it. A request you stop is not counted: Claude Code tells what it
            used only at the end.
          </p>
        </TabPanel>
      )}
    </main>
  );
}

/** Nothing in this time, or nothing ever. */
const Nothing = ({ period, all }: { period: Period; all: () => void }) => (
  <div className="empty">
    <h2>{PERIOD[period]}</h2>
    <p>Nothing was asked of Claude{period === 'all' ? ' yet' : ' in this time'}.</p>
    {period === 'all' ? (
      <>
        <p>
          What a flight asks of Claude is added up here: its cut, your notes, the critic and the
          words to post it with.
        </p>
        <Link className="key" to="/">
          <Icon name="film" />
          Go to your flights
        </Link>
      </>
    ) : (
      <Key onClick={all}>Show all time</Key>
    )}
  </div>
);

function Total({ total: t, period }: { total: UsageTotal; period: Period }) {
  const { split } = t;
  return (
    <Panel title={PERIOD[period]}>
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
      <details>
        <summary>Tokens by sort</summary>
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
      </details>
      <p className="quiet">
        Costs are estimates at API prices. With a Claude subscription, this use counts against your
        plan, and only extra usage is billed.
      </p>
    </Panel>
  );
}

const FEW = 8;
const BY = { flights: 'Flight', kinds: 'Kind', models: 'Model' } as const;
type By = keyof typeof BY;

/** Where it went, one way of looking at a time. */
function Groups({ data }: { data: UsageReport }) {
  const [by, setBy] = useState<By>('flights');
  const [whole, setWhole] = useState(false);
  const rows: readonly UsageGroup[] = data[by];
  return (
    <Panel icon="list" title="Where it went">
      <div className="tabs" role="group" aria-label="Show by">
        {(Object.keys(BY) as By[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === by}
            onClick={() => {
              setBy(k);
              setWhole(false);
            }}
          >
            {BY[k]}
          </button>
        ))}
      </div>
      <table className="numbers" aria-label={`By ${BY[by].toLowerCase()}`}>
        <thead>
          <tr>
            <th>{BY[by]}</th>
            <th>Tokens</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {(whole ? rows : rows.slice(0, FEW)).map((g) => (
            <tr key={g.key}>
              <td>
                <Named
                  flight={by === 'flights' && g.key ? g.key : null}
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

const MORE = 5;
function Requests({ list, of }: { list: readonly UsageRequest[]; of: number }) {
  const [shown, setShown] = useState(MORE);
  return (
    <Panel icon="list" title="Requests, newest first">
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
            setShown(shown + MORE * 4);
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
