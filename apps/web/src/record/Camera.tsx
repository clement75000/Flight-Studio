import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { DirectorMode, DirectorView } from '@flight-studio/core';
import { post, queries, useNow } from '../shared/api';
import { clock } from '../shared/format';
import { Key } from '../shared/ui';
import { refused } from './wrong';

const NAMES: Record<DirectorMode, string> = { off: 'Off', suggest: 'Suggest', auto: 'Auto' };

/** The live director's panel. The keys stay where they are whatever it says, to be found without looking. */
export function Camera({ d }: { d: DirectorView }) {
  const now = useNow();
  const tell = useMutation({
    mutationFn: ({ what, body }: { what: string; body?: object }) =>
      post(`/api/director/${what}`, body),
    onSettled: () => queries.invalidateQueries(),
  });
  const { error, reset } = tell;
  // It was about a shot that is gone by then.
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(reset, 8000);
    return () => {
      clearTimeout(t);
    };
  }, [error, reset]);
  // Pressed twice, it is asked once. The key isn't taken away for that: it would flicker and lose the focus.
  const ask = (what: string, body?: object) => {
    if (!tell.isPending) tell.mutate({ what, ...(body ? { body } : {}) });
  };
  const { playing, offer } = d;
  const auto = d.mode === 'auto';
  const card = playing ? 'filming' : offer?.planned ? 'planned' : '';
  const next =
    auto && offer && !playing
      ? [d.text, d.next !== null && `Plays in ${clock(Math.max(0, d.next - now) / 1000)}`]
          .filter(Boolean)
          .join(' ')
      : '';
  return (
    <section className={`panel camera ${card}`} aria-label="Camera">
      <header className="panel-head">
        <h2>Camera</h2>
        <div className="tabs" role="group" aria-label="Who moves the camera">
          {(['off', 'suggest', 'auto'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={d.mode === mode}
              onClick={() => {
                ask('mode', { mode });
              }}
            >
              {NAMES[mode]}
            </button>
          ))}
        </div>
      </header>
      {d.mode === 'off' && !playing ? (
        <p role="status">{error ? refused(error) : 'The camera is yours for the whole flight.'}</p>
      ) : (
        <>
          <div className="camera-says">
            <div role="status">
              {error ? (
                <p className="alone">{refused(error)}</p>
              ) : playing ? (
                <strong>{playing.title}</strong>
              ) : offer ? (
                <>
                  <strong>
                    {offer.title} <span className="quiet time">{Math.round(offer.seconds)} s</span>
                  </strong>
                  <p>{offer.why}</p>
                </>
              ) : (
                <p className="alone">{d.text}</p>
              )}
            </div>
            {/* The seconds are not read out one by one. */}
            {playing ? (
              <p className="camera-left">
                Your view comes back in{' '}
                <span className="time" role="timer">
                  {clock(Math.ceil(playing.left))}
                </span>
              </p>
            ) : (
              <p className="quiet time">{next}</p>
            )}
          </div>
          <div className="camera-keys">
            {playing || auto ? (
              <Key
                big
                disabled={!d.linked}
                onClick={() => {
                  ask('give-back');
                }}
              >
                {playing ? 'Give the view back' : 'Leave me the view'}
              </Key>
            ) : (
              <Key
                big
                {...(offer?.planned ? { look: 'pencil' as const } : {})}
                disabled={!offer}
                onClick={() => {
                  if (offer) ask('play', { id: offer.id });
                }}
              >
                Play this shot
              </Key>
            )}
            <Key
              big
              disabled={!offer || playing !== null}
              onClick={() => {
                ask('another');
              }}
            >
              Another one
            </Key>
          </div>
        </>
      )}
    </section>
  );
}
