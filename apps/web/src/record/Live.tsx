import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { DirectorView, Recording } from '@flight-studio/core';
import { post, useNow, useOnPc } from '../shared/api';
import { useAwake } from '../shared/awake';
import { clock, feet, size } from '../shared/format';
import { useServerLink } from '../shared/server-link';
import { Key } from '../shared/ui';
import { Icon } from '../shared/Icon';
import { Camera } from './Camera';
import { refused, SILENT_MS, wrongWith } from './wrong';

/**
 * Read at arm's length while flying: how long, that it works, and two big keys. Whatever changes stands above the
 * keys, and what is under the hand stays where it is.
 */
export function Live({
  r,
  d,
  marks,
  read,
}: {
  r: Recording;
  d: DirectorView | null;
  marks: number;
  /** When the server said all this, by the PC's clock. */
  read: number;
}) {
  const stop = useMutation({ mutationFn: () => post('/api/record/stop') });
  const mark = useMutation({ mutationFn: () => post('/api/record/mark') });
  const marked = useShort(mark.isSuccess, mark.submittedAt);
  const now = useNow();
  const link = useServerLink((s) => s.state);
  const lost = link === 'lost' || now - read > SILENT_MS;
  const wrong = wrongWith(r, read, lost);
  // On the PC the simulator does it. A phone beside it would go dark, and Mark is pressed without looking.
  const touch = useAwake(!useOnPc());
  const ending = r.state === 'finishing' || stop.isSuccess;
  // A number that may be old is worse than none.
  const live = !lost && (r.state !== 'recording' || read - r.beat <= SILENT_MS);
  // Once it is being saved, the film gets no longer.
  const seconds = ((ending ? r.beat : now) - r.startedAt) / 1000;
  return (
    <main className={`page live ${d && !ending ? 'directed' : ''}`}>
      <div className="live-top">
        {/* Red means that it films. */}
        <h1 className={ending ? '' : 'rec'} tabIndex={-1}>
          {!ending && <i aria-hidden="true" />}
          {r.state === 'starting'
            ? 'Starting'
            : ending
              ? 'Saving the recording'
              : r.test
                ? 'Testing'
                : 'Recording'}
        </h1>
        <p className="elapsed time">{clock(seconds)}</p>
        <dl className="readouts">
          <div>
            <dt>Phase</dt>
            <dd>{(live && r.phase) || '–'}</dd>
          </div>
          <div>
            <dt>Altitude</dt>
            <dd className="time">{live && r.alt !== null ? feet(r.alt) : '–'}</dd>
          </div>
          <div>
            <dt>Speed</dt>
            <dd className="time">{live && r.ias !== null ? `${r.ias} kt` : '–'}</dd>
          </div>
        </dl>
        <Says
          r={r}
          ending={ending}
          touch={touch}
          wrong={wrong}
          failed={
            stop.error
              ? `Not stopped. ${refused(stop.error)}`
              : mark.error
                ? `Not marked. ${refused(mark.error)}`
                : ''
          }
        />
        <p className="only-spoken" role="status">
          {marked ? 'Marked. Claude looks at this moment first.' : ''}
        </p>
      </div>
      {!ending && (
        <div className="live-deck">
          {d && <Camera d={d} />}
          {!r.test && (
            <LiveKeys
              marks={marks}
              marked={marked}
              mark={() => {
                if (stop.isError) stop.reset();
                if (!mark.isPending) mark.mutate();
              }}
              stopping={stop.isPending}
              stop={() => {
                if (mark.isError) mark.reset();
                stop.mutate();
              }}
            />
          )}
        </div>
      )}
    </main>
  );
}

/** True for two seconds after each time something was done. */
function useShort(done: boolean, at: number): boolean {
  const [over, setOver] = useState(0);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => {
      setOver(at);
    }, 2000);
    return () => {
      clearTimeout(t);
    };
  }, [done, at]);
  return done && over !== at;
}

/** Whether all is well, and one more line. Its place is always as high, so nothing moves when it changes. */
function Says({
  r,
  ending,
  touch,
  wrong,
  failed,
}: {
  r: Recording;
  ending: boolean;
  /** The screen stays on only once the page was touched. */
  touch: boolean;
  wrong: { what: string; so: string } | null;
  failed: string;
}) {
  if (failed || wrong)
    return (
      <div className="live-says wrong" role="alert">
        {wrong && <strong>{wrong.what}</strong>}
        <p>{failed || wrong?.so}</p>
      </div>
    );
  return (
    <div className="live-says">
      <p>
        {ending ? (
          'This takes a moment.'
        ) : r.state === 'starting' ? (
          'The recording is coming up.'
        ) : (
          <>
            Picture, sound and flight data are recorded.{' '}
            <span className="time">{size(r.freeBytes)}</span> left on the disk.
          </>
        )}
      </p>
      <p>
        {r.test
          ? 'The test ends by itself.'
          : ending
            ? 'You can leave this page.'
            : touch
              ? 'Touch the page once to keep this screen on.'
              : 'The recording goes on without this page.'}
      </p>
    </div>
  );
}

const ASK_MS = 15_000;
/**
 * Mark is pressed often and without looking, Stop once. Stop only asks: a second press in the same place keeps
 * the recording, and a question nobody answers goes away.
 */
function LiveKeys({
  marks,
  marked,
  mark,
  stopping,
  stop,
}: {
  marks: number;
  marked: boolean;
  mark: () => void;
  stopping: boolean;
  stop: () => void;
}) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const no = () => {
      setAsking(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') no();
    };
    const t = setTimeout(no, ASK_MS);
    addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      removeEventListener('keydown', key);
    };
  }, [asking]);
  return (
    <div className="live-keys">
      <Key
        big
        look="main"
        className={marked ? 'marked' : ''}
        aria-label={`Mark this moment${marks > 0 ? `, ${marks} marked` : ''}`}
        onClick={mark}
      >
        <Icon name={marked ? 'check' : 'flag'} />
        <span>{marked ? 'Marked' : 'Mark this moment'}</span>
        {marks > 0 && <span className="time">{marks}</span>}
      </Key>
      <Key
        big
        {...(asking || stopping ? {} : { icon: 'stop' as const })}
        onClick={() => {
          setAsking(!asking && !stopping);
        }}
      >
        {stopping ? 'Stopping' : asking ? 'Keep recording' : 'Stop recording'}
      </Key>
      {asking && (
        <div className="live-ask">
          <p role="alert">
            <strong>Stop recording?</strong> The flight is saved, and what you chose for after
            landing begins.
          </p>
          <Key
            icon="stop"
            big
            look="record"
            onClick={() => {
              setAsking(false);
              stop();
            }}
          >
            Yes, stop now
          </Key>
        </div>
      )}
    </div>
  );
}
