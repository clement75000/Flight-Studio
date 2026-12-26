import { useState } from 'react';
import { Link } from 'react-router';
import { ownBytes, type FlightSize } from '@flight-studio/core';
import { FolderSetup } from '../flights/FolderSetup';
import { isOn, useAppState, useJob } from '../shared/api';
import { day } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { DeleteFlight } from './DeleteFlight';
import { useStorage } from './data';
import { FreeUp } from './FreeUp';
import { MakeAgain } from './MakeAgain';
import { cardSize, partsOf, space } from './words';

export function StoragePage() {
  const library = useAppState().data?.settings.library;
  const { data, error } = useStorage();
  const [said, setSaid] = useState('');
  const flights = [...(data?.flights ?? [])].sort(
    (a, b) => (b.sizes ? ownBytes(b.sizes) : 0) - (a.sizes ? ownBytes(a.sizes) : 0),
  );
  const all = flights.reduce((n, f) => n + (f.sizes ? ownBytes(f.sizes) : 0), 0);
  const free = flights.reduce((n, f) => n + (f.sizes?.freeable ?? 0), 0);
  if (!library) return <FolderSetup />;
  return (
    <main className="page">
      <h1>Storage</h1>
      {error && <Trouble>{errorText(error)}</Trouble>}
      {!data && !error && <p role="status">Reading the sizes of your flights.</p>}
      {data && (
        <>
          <dl className="storage-totals">
            <div>
              <dt>Your flights take</dt>
              <dd>{space(all)}</dd>
            </div>
            <div>
              <dt>Free on {data.disk}</dt>
              <dd>{data.free === null ? 'Not known' : space(data.free)}</dd>
            </div>
            <div>
              <dt>Can be freed and made again</dt>
              <dd>{space(free)}</dd>
            </div>
          </dl>
          {data.recording && (
            <p>A recording is running. Sizes are read, and files removed, when it has ended.</p>
          )}
          <p className="storage-said" role="status">
            {said}
          </p>
          {flights.length === 0 && <p>There are no flights yet.</p>}
          {flights.length > 0 && (
            <Panel className="storage-list">
              <ul>
                {flights.map((f) => (
                  <Row key={f.id} f={f} still={data.recording} say={setSaid} />
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </main>
  );
}

function Row({ f, still, say }: { f: FlightSize; still: boolean; say: (text: string) => void }) {
  const [open, setOpen] = useState<'' | 'parts' | 'free' | 'delete'>('');
  const busy = isOn(useJob(f.id));
  const close = () => {
    setOpen('');
  };
  return (
    <li className="stack">
      <div className="storage-row">
        <div className="grow">
          <h2>
            <Link to={`/flight/${encodeURIComponent(f.id)}`}>{f.title}</Link>
          </h2>
          <p className="quiet">{day(f.at)}</p>
        </div>
        <strong className="storage-size time">{f.sizes ? cardSize(f.sizes) : '…'}</strong>
        <div className="row">
          <Key
            look="quiet"
            aria-expanded={open === 'parts'}
            disabled={!f.sizes}
            aria-label={`What takes the space in ${f.title}`}
            onClick={() => {
              setOpen(open === 'parts' ? '' : 'parts');
            }}
          >
            Details
          </Key>
          {!busy && (
            <>
              <Key
                aria-expanded={open === 'free'}
                disabled={still || !f.sizes?.freeable}
                aria-label={`Free up space in ${f.title}`}
                onClick={() => {
                  setOpen(open === 'free' ? '' : 'free');
                }}
              >
                {f.sizes?.freeable ? `Free up ${space(f.sizes.freeable)}` : 'Nothing to free up'}
              </Key>
              <Key
                look="quiet"
                aria-expanded={open === 'delete'}
                disabled={still}
                aria-label={`Delete ${f.title}`}
                onClick={() => {
                  setOpen(open === 'delete' ? '' : 'delete');
                }}
              >
                Delete
              </Key>
            </>
          )}
        </div>
      </div>
      {busy && <p>This flight has work that waits or runs. Its files stay until that has ended.</p>}
      {open === 'parts' && f.sizes && (
        <dl className="storage-parts">
          {partsOf(f.sizes).map((p) => (
            <div key={p.name}>
              <dt>{p.name}</dt>
              <dd>{p.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {f.freed > 0 && <MakeAgain id={f.id} bytes={f.freed} />}
      {open === 'free' && !busy && <FreeUp f={f} close={close} say={say} />}
      {open === 'delete' && !busy && <DeleteFlight f={f} close={close} say={say} />}
    </li>
  );
}
