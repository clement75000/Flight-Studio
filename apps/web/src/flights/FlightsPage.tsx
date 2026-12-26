import { useState } from 'react';
import { Link } from 'react-router';
import type { FlightSummary, Sizes } from '@flight-studio/core';
import { useAppState, useFlights, media } from '../shared/api';
import { day, minutes } from '../shared/format';
import { Key } from '../shared/ui';
import { useStorage } from '../storage/data';
import { cardSize, space } from '../storage/words';
import { OpenFootage } from './OpenFootage';
import { FolderSetup } from './FolderSetup';

const STAGE: Record<FlightSummary['stage'], string> = {
  empty: 'Nothing recorded yet',
  recorded: 'Being prepared',
  ready: 'Choose its film',
  cut: 'Being edited',
  rendered: 'Film rendered',
  published: 'Publish kit ready',
};
const NEXT: Record<FlightSummary['stage'], string> = {
  empty: '',
  recorded: '',
  ready: '',
  cut: '/cut',
  rendered: '/publish',
  published: '/publish',
};

export function FlightsPage() {
  const state = useAppState().data;
  const flights = useFlights().data;
  const storage = useStorage().data;
  const [opening, setOpening] = useState(false);
  if (!state?.settings.library) return <FolderSetup />;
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
          <h2>Land, and choose your film</h2>
          <p>
            Record a flight and fly it as you like. When you stop, the studio finds its big moments
            and Claude offers three films to choose from. You decide, change and add at every step.
          </p>
          <p>
            You can also open footage you already have: a sim-session folder, a finished Sim-Pilot
            run, or any video.
          </p>
        </div>
      )}
      <ul className="flights">
        {flights?.map((f) => (
          <li key={f.id}>
            <Link to={`/flight/${encodeURIComponent(f.id)}${NEXT[f.stage]}`}>
              {f.poster ? (
                <img src={media(f.id, f.poster)} alt="" loading="lazy" />
              ) : (
                <span className="no-poster" />
              )}
              <strong>{f.title}</strong>
              <span className="quiet">
                {day(f.at)}, {minutes(f.seconds)} filmed
              </span>
              <span>{f.freed ? 'Its editing files were removed' : STAGE[f.stage]}</span>
              <FlightSize sizes={storage?.flights.find((x) => x.id === f.id)?.sizes} />
            </Link>
          </li>
        ))}
      </ul>
      {storage && storage.flights.length > 0 && (
        <p>
          {storage.free !== null && `${space(storage.free)} free on ${storage.disk}. `}
          <Link className="key quiet" to="/storage">
            See what takes space
          </Link>
        </p>
      )}
    </main>
  );
}

const FlightSize = ({ sizes }: { sizes: Sizes | null | undefined }) =>
  sizes ? <span className="quiet time">{cardSize(sizes)}</span> : null;
