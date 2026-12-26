import { useMutation } from '@tanstack/react-query';
import type { DirectorMode, DirectorView } from '@flight-studio/core';
import { post, queries, useNow } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';

const NAMES: Record<DirectorMode, string> = { off: 'Off', suggest: 'Suggest', auto: 'Auto' };

/** The live director's panel. The keys stay where they are whatever it says, to be found without looking. */
export function Camera({ d }: { d: DirectorView }) {
  const now = useNow();
  const tell = useMutation({
    mutationFn: ({ what, body }: { what: string; body?: object }) =>
      post(`/api/director/${what}`, body),
    onSettled: () => queries.invalidateQueries(),
  });
  const { playing, offer } = d;
  // The pilot chooses, or Auto tells what it will play.
  const choosing = d.mode === 'suggest' && !playing;
  const planned = d.mode === 'auto' && offer?.planned;
  const card = playing ? 'filming' : planned ? 'planned' : '';
  return (
    <section
      className={`panel camera ${card} ${d.mode === 'suggest' ? 'choosing' : ''}`}
      aria-label="Camera"
    >
      <header className="panel-head">
        <h2>Camera</h2>
        <div className="tabs" role="group" aria-label="Who moves the camera">
          {(['off', 'suggest', 'auto'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={d.mode === mode}
              onClick={() => {
                tell.mutate({ what: 'mode', body: { mode } });
              }}
            >
              {NAMES[mode]}
            </button>
          ))}
        </div>
      </header>
      <div className="camera-says" role="status">
        {choosing && offer ? (
          <div className="shots" role="group" aria-label="Choose a shot">
            {[offer, ...d.others].map((o) => (
              <button
                key={o.id}
                type="button"
                className={o.planned ? 'planned' : ''}
                disabled={tell.isPending}
                onClick={() => {
                  tell.mutate({ what: 'play', body: { id: o.id } });
                }}
              >
                <strong>
                  <span className="only-spoken">Play </span>
                  {o.title} <span className="quiet time">{Math.round(o.seconds)} s</span>
                </strong>
                <span className="quiet">{o.why}</span>
              </button>
            ))}
          </div>
        ) : playing ? (
          <>
            <strong>{playing.title}</strong>
            <p>
              Your view comes back in{' '}
              <span className="time" role="timer">
                {clock(Math.ceil(playing.left))}
              </span>
            </p>
          </>
        ) : offer ? (
          <>
            <strong>
              {offer.title} <span className="quiet time">{Math.round(offer.seconds)} s</span>
            </strong>
            <p>{offer.why}</p>
          </>
        ) : (
          <p>{d.mode === 'off' ? 'The camera is yours for the whole flight.' : d.text}</p>
        )}
      </div>
      {d.mode === 'auto' && offer && !playing && (
        <p className="quiet">
          {d.text}{' '}
          {d.next !== null && (
            <>
              Plays in <span className="time">{clock(Math.max(0, d.next - now) / 1000)}</span>
            </>
          )}
        </p>
      )}
      {(d.mode !== 'off' || playing) && (
        <div className="row camera-keys">
          {(playing || d.mode === 'auto') && (
            <Key
              big
              look="main"
              disabled={!d.linked}
              onClick={() => {
                tell.mutate({ what: 'give-back' });
              }}
            >
              {playing ? 'Give the view back' : 'Leave me the view'}
            </Key>
          )}
          <Key
            big
            disabled={!offer || playing !== null || tell.isPending}
            onClick={() => {
              tell.mutate({ what: 'another' });
            }}
          >
            {d.mode === 'suggest' ? 'Other shots' : 'Another one'}
          </Key>
        </div>
      )}
      {tell.error && <Trouble>{errorText(tell.error)}</Trouble>}
    </section>
  );
}
