import { useState } from 'react';
import { Link } from 'react-router';
import { modelName, SORTS, type UsageReport, type UsageSort } from '@flight-studio/core';
import { Key, Panel } from '../shared/ui';
import { count, moment, money, short } from './words';

const SORT: Record<UsageSort, string> = { newest: 'Newest', costliest: 'Costliest' };
const FIRST = 10;

export function Requests({
  data,
  sort,
  onSort,
}: {
  data: UsageReport;
  sort: UsageSort;
  onSort: (sort: UsageSort) => void;
}) {
  const [shown, setShown] = useState(FIRST);
  const { requests: list, total } = data;
  return (
    <Panel
      icon="list"
      title={`Requests, ${SORT[data.sort].toLowerCase()} first`}
      aside={
        <div className="tabs" role="group" aria-label="Show first">
          {SORTS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === sort}
              onClick={() => {
                onSort(s);
              }}
            >
              {SORT[s]}
            </button>
          ))}
        </div>
      }
    >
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
            setShown(shown + FIRST * 2);
          }}
        >
          Show more
        </Key>
      )}
      {total.requests > list.length && shown >= list.length && (
        <p className="quiet">
          These are the {SORT[data.sort].toLowerCase()} {list.length} of {count(total.requests)}.
          All are in the totals.
        </p>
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
