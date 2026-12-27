import { useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { LandingChoice } from '@flight-studio/core';
import { ApiError, media, useAppState, useFlights } from '../shared/api';
import { day, minutes } from '../shared/format';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { useStorage } from '../storage/data';
import { space } from '../storage/words';
import { FolderGone, FolderSetup, useFolder } from './FolderSetup';
import { OpenFootage } from './OpenFootage';
import { found, isLive, sorted, type Listed } from './words';
import { Icon } from '../shared/Icon';

/** From here on a list is too long to look through. */
const MANY = 12;

export function FlightsPage() {
  const state = useAppState().data;
  const { data: flights, error, refetch, isFetching } = useFlights();
  // Also in the address, so that it is still there after a look at a flight. The address follows a moment later:
  // read back from there, fast typing would lose letters.
  const [params, setParams] = useSearchParams();
  const [find, setFind] = useState(params.get('find') ?? '');
  const [opening, setOpening] = useState(false);
  const openKey = useRef<HTMLSpanElement>(null);
  const folder = useFolder();
  if (!state || folder === 'none') return <FolderSetup />;
  if (folder === 'gone') return <FolderGone />;

  const words = find.trim();
  const list = words ? flights?.filter((f) => found(f, words)) : flights;
  const { turn, going, done, empty } = sorted(list ?? [], state.jobs, state.recording);
  const none = flights?.length === 0;
  const many = (flights?.length ?? 0) > MANY;
  const rest = [...going, ...done];
  const look = (text: string) => {
    setFind(text);
    setParams(text ? { find: text } : {}, { replace: true });
  };
  const keys = (
    <div className="row">
      <Link className={`key ${opening ? '' : 'main'}`} to="/record">
        <Icon name="record" />
        {isLive(state.recording) ? 'Go to the recording' : 'Record a flight'}
      </Link>
      <span ref={openKey}>
        <Key
          icon="folder"
          aria-expanded={opening}
          onClick={() => {
            setOpening(!opening);
          }}
        >
          Open footage
        </Key>
      </span>
    </div>
  );
  return (
    <main className="page flights-page">
      <div className="head">
        <h1>Flights</h1>
        {!none && keys}
      </div>
      {opening && (
        <OpenFootage
          close={() => {
            setOpening(false);
            openKey.current?.querySelector('button')?.focus();
          }}
        />
      )}
      {error && !(flights && error instanceof ApiError && error.status === 0) && (
        <Trouble
          action={
            <Key
              icon="refresh"
              disabled={isFetching}
              onClick={() => {
                void refetch();
              }}
            >
              {isFetching ? 'Trying' : 'Try again'}
            </Key>
          }
        >
          <strong>
            {flights ? 'This list may be out of date.' : 'Your flights could not be read.'}
          </strong>
          <p>{errorText(error)}</p>
        </Trouble>
      )}
      {!flights && !error && <p role="status">Reading your flights.</p>}
      {none && <NoFlights landing={state.settings.landing}>{keys}</NoFlights>}
      {flights && (many || words) && (
        <div className="flights-find">
          <Field label="Find a flight">
            <input
              value={find}
              placeholder="Part of its name or date"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                look(e.target.value);
              }}
            />
          </Field>
          {words && (
            <Key
              look="quiet"
              onClick={() => {
                look('');
              }}
            >
              Show all {flights.length}
            </Key>
          )}
          <p className="quiet" role="status">
            {words &&
              (list?.length
                ? `${list.length === 1 ? '1 flight' : `${list.length} flights`} found`
                : 'No flight has this in its name or date.')}
          </p>
        </div>
      )}
      <Group title="Waiting for you" list={turn} />
      {many ? (
        <>
          <Group title="To go on with" list={going} />
          <Group title="Finished" list={done} />
        </>
      ) : (
        <Group title="Your flights" list={rest} />
      )}
      {empty.length > 0 && (
        <details open={words ? true : undefined}>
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
      {flights && !none && <Room />}
    </main>
  );
}

function Room() {
  const { data } = useStorage();
  return (
    <p className="flights-foot">
      {data && data.free !== null && <span>{`${space(data.free)} free on ${data.disk}`}</span>}
      <Link to="/storage">See what takes space</Link>
    </p>
  );
}

const AFTER: Record<LandingChoice, string> = {
  critic:
    'When you stop, the studio finds its big moments. Claude makes a first cut, and proposes how to make it better.',
  cut: 'When you stop, the studio finds its big moments, and Claude makes a first cut for your notes.',
  film: 'When you stop, the studio finds its big moments, Claude makes a cut, and the film is rendered.',
  nothing: 'When you stop, the studio finds its big moments. Ask Claude for a first cut then.',
};
const NoFlights = ({ landing, children }: { landing: LandingChoice; children: ReactNode }) => (
  <div className="empty">
    <h2>
      {landing === 'nothing'
        ? 'Your first film starts with a flight'
        : landing === 'film'
          ? 'Land, and a film is waiting'
          : 'Land, and a first cut is waiting'}
    </h2>
    <p>Record a flight and fly it as you like. {AFTER[landing]}</p>
    <p>
      You can also open footage you already have: a sim-session folder, a finished Sim-Pilot run, or
      any video.
    </p>
    {children}
  </div>
);

const Group = ({ title, list }: { title: string; list: readonly Listed[] }) =>
  list.length > 0 && (
    <section className="stack" aria-label={title}>
      <h2>
        {title} <span className="quiet time">{list.length}</span>
      </h2>
      <ul className="flights">
        {list.map((x) => (
          <Flight key={x.f.id} {...x} />
        ))}
      </ul>
    </section>
  );

const Flight = ({ f, n }: Listed) => (
  <li>
    <Link to={n.live ? '/record' : `/flight/${encodeURIComponent(f.id)}${n.page}`}>
      {f.poster ? (
        <Poster key={f.poster} src={media(f.id, f.poster)} />
      ) : (
        <span className="no-poster">No picture yet</span>
      )}
      <span className="flight-words">
        <strong>{f.title}</strong>
        <span className="quiet">
          {day(f.at)}
          {f.seconds > 0 && `, ${minutes(f.seconds)}`}
        </span>
        <span className={`next ${n.turn}`}>
          {n.turn === 'wrong' && (
            <span className="sign" aria-hidden="true">
              !
            </span>
          )}
          {n.live ? (
            <span className="rec">
              <i aria-hidden="true" />
              {n.text}
            </span>
          ) : (
            <span>{n.text}</span>
          )}
        </span>
        {n.job && (
          <progress
            aria-label={n.text}
            {...(n.job.progress === null ? {} : { value: n.job.progress })}
          />
        )}
      </span>
    </Link>
  </li>
);

/** A picture that can't be read leaves its place, not a broken one. */
function Poster({ src }: { src: string }) {
  const [lost, setLost] = useState(false);
  return lost ? (
    <span className="no-poster">No picture</span>
  ) : (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => {
        setLost(true);
      }}
    />
  );
}
