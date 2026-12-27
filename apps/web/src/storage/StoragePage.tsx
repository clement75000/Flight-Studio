import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ownBytes, type FlightSize } from '@flight-studio/core';
import { FolderGone, FolderSetup, useFolder } from '../flights/FolderSetup';
import { isOn, useJob } from '../shared/api';
import { day } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { DeleteFlight } from './DeleteFlight';
import { useStorage } from './data';
import { FreeUp } from './FreeUp';
import { MakeAgain } from './MakeAgain';
import { bySize, cardSize, partsOf, space } from './words';

export function StoragePage() {
  const folder = useFolder();
  const { data, error, refetch, isFetching } = useStorage();
  const [said, setSaid] = useState('');
  const notice = useRef<HTMLDivElement>(null);
  if (folder === 'none') return <FolderSetup />;
  if (folder === 'gone') return <FolderGone />;
  const flights = bySize(data?.flights ?? []);
  // While a recording runs, sizes that were not read yet are not known.
  const known = flights.every((f) => f.sizes);
  const all = flights.reduce((n, f) => n + (f.sizes ? ownBytes(f.sizes) : 0), 0);
  const free = flights.reduce((n, f) => n + (f.sizes?.freeable ?? 0), 0);
  const say = (text: string) => {
    setSaid(text);
    // What was pressed is gone: go on from here.
    notice.current?.focus({ preventScroll: true });
  };
  return (
    <main className="page">
      <h1>Storage</h1>
      {error && (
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
          {data && <strong>These sizes may be out of date.</strong>}
          <p>{errorText(error)}</p>
        </Trouble>
      )}
      {!data && !error && <p role="status">Reading the sizes of your flights.</p>}
      {data && flights.length === 0 && <p>There are no flights yet, so nothing takes space.</p>}
      {data && flights.length > 0 && (
        <>
          <dl className="storage-totals">
            <div>
              <dt>Your flights take</dt>
              <dd>{known ? space(all) : 'Not known yet'}</dd>
            </div>
            <div>
              <dt>Free on {data.disk}</dt>
              <dd>{data.free === null ? 'Not known' : space(data.free)}</dd>
            </div>
            <div>
              <dt>Can be freed and made again</dt>
              <dd>{known ? space(free) : 'Not known yet'}</dd>
            </div>
          </dl>
          {data.recording && (
            <p>
              A recording is running, so nothing can be removed now
              {known ? '' : ', and sizes are read when it has ended'}.
            </p>
          )}
          <Panel className="storage-list">
            <ul>
              {flights.map((f) => (
                <Row key={f.id} f={f} still={data.recording} say={say} />
              ))}
            </ul>
          </Panel>
        </>
      )}
      <div ref={notice} className="storage-said" role="status" tabIndex={-1}>
        {said && <p className="wrap">{said}</p>}
        {said && (
          <Key
            look="quiet"
            onClick={() => {
              setSaid('');
            }}
          >
            Close
          </Key>
        )}
      </div>
    </main>
  );
}

function Row({ f, still, say }: { f: FlightSize; still: boolean; say: (text: string) => void }) {
  const [open, setOpen] = useState<'' | 'parts' | 'free' | 'delete'>('');
  const row = useRef<HTMLLIElement>(null);
  const busy = isOn(useJob(f.id));
  const fixed = busy || still;
  const close = () => {
    row.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
    setOpen('');
  };
  const turn = (to: 'parts' | 'free' | 'delete') => () => {
    setOpen(open === to ? '' : to);
  };
  return (
    <li ref={row}>
      <h2 className="storage-name">
        <Link to={`/flight/${encodeURIComponent(f.id)}`}>
          <span>{f.title}</span> <small>{day(f.at)}</small>
        </Link>
      </h2>
      {f.sizes ? (
        <strong className="storage-size time">{cardSize(f.sizes)}</strong>
      ) : (
        <span className="storage-size quiet">Not read yet</span>
      )}
      <div className="storage-keys">
        {f.sizes && (
          <Key
            look="quiet"
            aria-expanded={open === 'parts'}
            aria-label={`What takes the space in ${f.title}`}
            onClick={turn('parts')}
          >
            Details
          </Key>
        )}
        {!fixed && Boolean(f.sizes?.freeable) && (
          <Key
            icon="disk"
            className="storage-free"
            aria-expanded={open === 'free'}
            aria-label={`Free up space in ${f.title}`}
            onClick={turn('free')}
          >
            Free up {space(f.sizes?.freeable ?? 0)}
          </Key>
        )}
        {!fixed && f.sizes?.freeable === 0 && !f.freed && (
          <span className="storage-free quiet">Nothing to free up</span>
        )}
        {!fixed && (
          <Key
            icon="trash"
            look="quiet"
            className="storage-delete"
            aria-expanded={open === 'delete'}
            aria-label={`Delete ${f.title}`}
            onClick={turn('delete')}
          >
            Delete
          </Key>
        )}
      </div>
      {busy && !still && (
        <p className="storage-wide">
          This flight has work that waits or runs. Its files stay until that has ended.
        </p>
      )}
      {open === 'parts' && f.sizes && (
        <dl className="storage-parts storage-wide">
          {partsOf(f.sizes).map((p) => (
            <div key={p.name}>
              <dt>{p.name}</dt>
              <dd>{p.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {f.freed > 0 && !still && <MakeAgain id={f.id} bytes={f.freed} line />}
      {open === 'free' && !fixed && <FreeUp f={f} close={close} say={say} />}
      {open === 'delete' && !fixed && <DeleteFlight f={f} close={close} say={say} />}
    </li>
  );
}
