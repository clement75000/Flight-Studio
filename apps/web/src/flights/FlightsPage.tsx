import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { FlightSummary, LandingChoice } from '@flight-studio/core';
import { ApiError, coverUrl, media, useAppState, useFlights } from '../shared/api';
import { day, minutes } from '../shared/format';
import { skyline, withRoom } from '../shared/sky';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { useStorage } from '../storage/data';
import { space } from '../storage/words';
import { FolderGone, FolderSetup, useFolder } from './FolderSetup';
import { OpenFootage } from './OpenFootage';
import { found, isLive, sorted, type Listed, type Next } from './words';
import { Icon } from '../shared/Icon';

/** From here on a list is too long to look through. */
const MANY = 12;

/** Every flight is a picture under its own altitude. The one that comes first fills the page. */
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
  // What is being recorded has no picture yet: it leads only when there is nothing else.
  const first = words
    ? undefined
    : [...turn, ...going, ...done].toSorted(
        (a, b) => Number(Boolean(a.n.live)) - Number(Boolean(b.n.live)),
      )[0];
  const others = (l: readonly Listed[]) => l.filter((x) => x !== first);
  // The large picture has the page's keys in its sky, unless there is a list to look through.
  const plain = many || Boolean(words) || !first;
  const look = (text: string) => {
    setFind(text);
    setParams(text ? { find: text } : {}, { replace: true });
  };
  const keys = (
    <div className="row">
      <Link className={`key ${opening || first ? '' : 'main'}`} to="/record">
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
      {plain ? (
        <div className="head">
          <h1>Flights</h1>
          {!none && keys}
        </div>
      ) : (
        <h1 className="only-spoken">Flights</h1>
      )}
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
      {first && <First {...first}>{!plain && keys}</First>}
      <Group title="Waiting for you" list={others(turn)} />
      {many ? (
        <>
          <Group title="To go on with" list={others(going)} />
          <Group title="Finished" list={others(done)} />
        </>
      ) : (
        <Group
          title={first ? 'Other flights' : 'Your flights'}
          list={others([...going, ...done])}
        />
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

const to = ({ f, n }: Listed) =>
  n.live ? '/record' : `/flight/${encodeURIComponent(f.id)}${n.page}`;
const filmed = (f: FlightSummary) =>
  `${day(f.at)}${f.seconds > 0 ? `, ${minutes(f.seconds)}` : ''}`;

/** The large one: its words are in the sky before the climb. */
const First = ({ f, n, children }: Listed & { children: ReactNode }) => (
  <section
    className="hero"
    aria-label={f.title}
    style={
      {
        '--shape': skyline(withRoom(f.outline)),
        '--shape-low': skyline(f.outline, 0.45),
      } as CSSProperties
    }
  >
    <Picture
      key={f.cover}
      src={f.cover === null ? null : coverUrl(f)}
      until={f.poster && media(f.id, f.poster)}
    />
    <div className="hero-words">
      <h2 className={`display ${f.title.length > 24 ? 'long' : ''}`}>{f.title}</h2>
      <p>{filmed(f)}</p>
      <NextWords n={n} />
      <Link className="key main" aria-label={`${n.go}: ${f.title}`} to={to({ f, n })}>
        {n.go}
      </Link>
    </div>
    {children}
  </section>
);

const Flight = ({ f, n }: Listed) => {
  // The large picture of one that never led the page is not made yet: its small one is there.
  const src = f.cover ? coverUrl(f) : f.poster && media(f.id, f.poster);
  return (
    <li>
      <Link to={to({ f, n })}>
        <Picture key={src} src={src} shape={skyline(f.outline, 0.34)} />
        <span className="flight-words">
          <strong className="display">{f.title}</strong>
          <span className="quiet">{filmed(f)}</span>
          <NextWords n={n} />
        </span>
      </Link>
    </li>
  );
};

const NextWords = ({ n }: { n: Next }) => (
  <>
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
  </>
);

/** A picture under the flight's altitude. One that is not there, or can't be read, leaves its shape. */
function Picture({
  src,
  shape,
  until,
}: {
  src: string | null;
  shape?: string;
  /** Shown while the picture itself is on its way: the first time, it is still to be made. */
  until?: string | null;
}) {
  const [lost, setLost] = useState(false);
  return (
    <span className="flight-picture" style={shape ? { clipPath: shape } : undefined}>
      {src && !lost ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          style={until ? { backgroundImage: `url("${until}")` } : undefined}
          onError={() => {
            setLost(true);
          }}
        />
      ) : (
        <span className="no-poster">{src ? 'No picture' : 'No picture yet'}</span>
      )}
    </span>
  );
}
