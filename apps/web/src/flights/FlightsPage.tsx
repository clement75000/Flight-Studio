import { useState } from 'react';
import { Link } from 'react-router';
import type { FlightSummary } from '@flight-studio/core';
import { useAppState, useFlights, media } from '../shared/api';
import { day, minutes } from '../shared/format';
import { Key } from '../shared/ui';
import { useStorage } from '../storage/data';
import { space } from '../storage/words';
import { OpenFootage } from './OpenFootage';
import { FolderSetup } from './FolderSetup';
import { next, type Next } from './words';

export function FlightsPage() {
  const state = useAppState().data;
  const flights = useFlights().data;
  const storage = useStorage().data;
  const [opening, setOpening] = useState(false);
  if (!state?.settings.library) return <FolderSetup />;
  const all = (flights ?? []).map((f) => ({ f, n: next(f, state.jobs) }));
  const turn = all.filter(({ n }) => n.turn);
  const empty = all.filter(({ f, n }) => !n.turn && !n.job && f.stage === 'empty');
  const rest = all.filter((x) => !turn.includes(x) && !empty.includes(x));
  return (
    <main className="page">
      <div className="head">
        <h1>Flights</h1>
        <div className="row">
          <Key
            onClick={() => {
              setOpening(true);
            }}
          >
            Open footage
          </Key>
          <Link className="key main" to="/record">
            Record a flight
          </Link>
        </div>
      </div>
      {opening && (
        <OpenFootage
          close={() => {
            setOpening(false);
          }}
        />
      )}
      {flights?.length === 0 && !opening && (
        <div className="empty">
          <h2>Land, and a first cut is waiting</h2>
          <p>
            Record a flight and fly it as you like. When you stop, the studio finds its big moments
            and Claude makes a first cut for your notes.
          </p>
          <p>
            You can also open footage you already have: a sim-session folder, a finished Sim-Pilot
            run, or any video.
          </p>
        </div>
      )}
      {turn.length > 0 && <Group title="Waiting for you" list={turn} />}
      {rest.length > 0 && <Group title={turn.length > 0 ? 'Your flights' : ''} list={rest} />}
      {empty.length > 0 && (
        <details>
          <summary>
            {empty.length === 1
              ? '1 flight with nothing recorded'
              : `${empty.length} flights with nothing recorded`}
          </summary>
          <ul className="empty-flights">
            {empty.map(({ f }) => (
              <li key={f.id}>
                <Link to={`/flight/${encodeURIComponent(f.id)}`}>
                  {f.title} <span className="quiet">{day(f.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {storage && storage.flights.length > 0 && (
        <p className="flights-foot">
          {storage.free !== null && (
            <span>{`${space(storage.free)} free on ${storage.disk}.`}</span>
          )}
          <Link to="/storage">See what takes space</Link>
        </p>
      )}
    </main>
  );
}

const Group = ({ title, list }: { title: string; list: { f: FlightSummary; n: Next }[] }) => (
  <section className="stack" aria-label={title || 'Your flights'}>
    {title && <h2>{title}</h2>}
    <ul className="flights">
      {list.map(({ f, n }) => (
        <li key={f.id}>
          <Link to={`/flight/${encodeURIComponent(f.id)}${n.page}`}>
            {f.poster ? (
              <img src={media(f.id, f.poster)} alt="" loading="lazy" />
            ) : (
              <span className="no-poster" />
            )}
            <strong>{f.title}</strong>
            <span className="quiet">
              {day(f.at)}, {minutes(f.seconds)} filmed
            </span>
            <span className={`next ${n.turn}`}>
              {n.turn === 'wrong' && (
                <span className="sign" aria-hidden="true">
                  !
                </span>
              )}
              <span>{n.text}</span>
            </span>
            {n.job && (
              <progress
                aria-label={n.text}
                {...(n.job.progress === null ? {} : { value: n.job.progress })}
              />
            )}
          </Link>
        </li>
      ))}
    </ul>
  </section>
);
