import { useRef } from 'react';
import { Link } from 'react-router';
import { modelName, PERIODS, type UsageReport } from '@flight-studio/core';
import { Icon } from '../shared/Icon';
import { Key } from '../shared/ui';
import type { Slice } from './slice';
import { PERIOD, PERIOD_KEY } from './words';

/** What the page looks at: a time, and what was chosen in the lists. All that is under it follows. */
export function Filters({
  slice,
  data,
  onChange,
}: {
  slice: Slice;
  data: UsageReport;
  onChange: (change: Partial<Slice>) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const { flight, kind, model } = slice;
  const title =
    data.title ??
    data.flights.find((f) => f.key === flight)?.name ??
    (flight === '' ? 'The next flight' : 'Not in your flights folder');
  const chosen = [
    ...(flight === undefined ? [] : [{ of: 'flight', word: 'Flight', name: title }]),
    ...(kind === undefined ? [] : [{ of: 'kind', word: 'Kind', name: kind }]),
    ...(model === undefined ? [] : [{ of: 'model', word: 'Model', name: modelName(model) }]),
  ];
  // The key that was pressed goes away: the keyboard goes on from the row.
  const drop = (change: Partial<Slice>) => {
    onChange(change);
    row.current?.focus();
  };
  return (
    <div className="filters" ref={row} tabIndex={-1} role="group" aria-label="What to show">
      <div className="tabs periods" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === slice.period}
            title={PERIOD[p]}
            onClick={() => {
              onChange({ period: p });
            }}
          >
            {PERIOD_KEY[p]}
          </button>
        ))}
      </div>
      {chosen.map((c) => (
        <Key
          key={c.of}
          className="chosen"
          onClick={() => {
            drop({ [c.of]: undefined });
          }}
        >
          <span className="only-spoken">Stop showing only </span>
          <span className="chosen-name">
            {c.word}: {c.name}
          </span>
          <Icon name="close" size={16} />
        </Key>
      ))}
      {chosen.length > 1 && (
        <Key
          look="quiet"
          onClick={() => {
            drop({ flight: undefined, kind: undefined, model: undefined });
          }}
        >
          Show everything
        </Key>
      )}
      {flight && data.title !== null && (
        <Link className="key quiet" to={`/flight/${encodeURIComponent(flight)}`}>
          <Icon name="film" />
          Open the flight
        </Link>
      )}
    </div>
  );
}
