import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DirectorView, Recording } from '@flight-studio/core';
import { Elapsed } from '../App';
import { post } from '../shared/api';
import { feet, size } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { Camera } from './Camera';

/** Read at arm's length while flying: how long, that it works, and two big keys. */
export function Live({ r, d }: { r: Recording; d: DirectorView | null }) {
  const [asking, setAsking] = useState(false);
  const stop = useMutation({ mutationFn: () => post('/api/record/stop') });
  const mark = useMutation({ mutationFn: () => post('/api/record/mark') });
  const ending = r.state === 'finishing' || stop.isSuccess;
  return (
    <main className={`page live ${d ? 'directed' : ''}`}>
      <h1 className="rec">
        <i aria-hidden="true" />
        {r.state === 'starting'
          ? 'Starting'
          : ending
            ? 'Saving the recording'
            : r.test
              ? 'Testing'
              : 'Recording'}
      </h1>
      <p className="elapsed">
        <Elapsed since={r.startedAt} />
      </p>
      {d && !ending && <Camera d={d} />}
      <dl className="readouts">
        <div>
          <dt>Phase</dt>
          <dd>{r.phase || '–'}</dd>
        </div>
        <div>
          <dt>Altitude</dt>
          <dd className="time">{r.alt === null ? '–' : feet(r.alt)}</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd className="time">{r.ias === null ? '–' : `${r.ias} kt`}</dd>
        </div>
        <div>
          <dt>Simulator</dt>
          <dd>{r.simulator ? 'Connected' : 'No data'}</dd>
        </div>
        <div>
          <dt>Sound</dt>
          <dd>{r.sound ? 'Recording' : 'None yet'}</dd>
        </div>
        <div>
          <dt>Filmed</dt>
          <dd className="time">{size(r.bytes)}</dd>
        </div>
        <div>
          <dt>Disk left</dt>
          <dd className="time">{size(r.freeBytes)}</dd>
        </div>
      </dl>
      {(stop.error ?? mark.error) && <Trouble>{errorText(stop.error ?? mark.error)}</Trouble>}
      {!r.test && !ending && (
        <div className="live-keys">
          <Key
            big
            look="main"
            onClick={() => {
              mark.mutate();
            }}
          >
            Mark this moment
          </Key>
          {asking ? (
            <>
              <Key
                big
                look="record"
                onClick={() => {
                  stop.mutate();
                }}
              >
                Yes, stop now
              </Key>
              <Key
                big
                onClick={() => {
                  setAsking(false);
                }}
              >
                Keep recording
              </Key>
            </>
          ) : (
            <Key
              big
              onClick={() => {
                setAsking(true);
              }}
            >
              Stop recording
            </Key>
          )}
        </div>
      )}
      <p className="quiet" role="status">
        {mark.isSuccess ? 'Marked. Claude will look at this moment first. ' : ''}
        {r.test
          ? 'The test ends by itself.'
          : 'You can close this page: the recording goes on until you stop it.'}
      </p>
    </main>
  );
}
