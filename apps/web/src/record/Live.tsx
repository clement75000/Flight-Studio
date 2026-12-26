import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DirectorView, Recording } from '@flight-studio/core';
import { Elapsed } from '../App';
import { post } from '../shared/api';
import { feet, size } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { Camera } from './Camera';

/** Read at arm's length while flying: how long, that it works, and two big keys. */
export function Live({ r, d, marks }: { r: Recording; d: DirectorView | null; marks: number }) {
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
      </dl>
      {!ending && <Works r={r} />}
      {(stop.error ?? mark.error) && <Trouble>{errorText(stop.error ?? mark.error)}</Trouble>}
      {/* Nothing else in the line of words moves the keys: they are found without looking. */}
      <p className="quiet" role="status">
        {mark.isSuccess
          ? 'Marked. Claude will look at this moment first.'
          : r.test
            ? 'The test ends by itself.'
            : 'You can close this page: the recording goes on.'}
      </p>
      {!r.test && !ending && (
        <div className="live-keys">
          {asking ? (
            <>
              <Key
                big
                onClick={() => {
                  setAsking(false);
                }}
              >
                Keep recording
              </Key>
              <Key
                big
                look="record"
                onClick={() => {
                  stop.mutate();
                }}
              >
                Yes, stop now
              </Key>
            </>
          ) : (
            <>
              <Key
                big
                look="main"
                onClick={() => {
                  mark.mutate();
                }}
              >
                Mark this moment
                {marks > 0 && (
                  <span className="time" aria-label={`, ${marks} marked`}>
                    {marks}
                  </span>
                )}
              </Key>
              <Key
                big
                onClick={() => {
                  setAsking(true);
                }}
              >
                Stop recording
              </Key>
            </>
          )}
        </div>
      )}
    </main>
  );
}

const LOW = 10e9;
/** One line that all is well, which says so when it isn't. */
function Works({ r }: { r: Recording }) {
  const wrong = [
    ...(r.simulator ? [] : ['no flight data from the simulator']),
    ...(r.sound ? [] : ['no sound']),
    ...(r.freeBytes < LOW ? [`only ${size(r.freeBytes)} left on the disk`] : []),
  ];
  // The first seconds are still coming up.
  if (r.state === 'starting') return <p className="quiet">The recording is coming up.</p>;
  if (wrong.length === 0)
    return (
      <p className="quiet">
        Picture, sound and flight data are recorded.{' '}
        <span className="time">{size(r.freeBytes)}</span> left on the disk.
      </p>
    );
  const words = wrong.join(', ');
  return (
    <p className="live-wrong" role="status">
      <span className="sign" aria-hidden="true">
        !
      </span>
      <strong>
        {words.charAt(0).toUpperCase()}
        {words.slice(1)}
      </strong>
    </p>
  );
}
