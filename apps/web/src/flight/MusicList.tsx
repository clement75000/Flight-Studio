import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import type { FlightView, Sound, SoundView, Terms } from '@flight-studio/core';
import { call, flightUrl, keys, media, queries } from '../shared/api';
import { Choice } from '../shared/Choice';
import { clock } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { fromWhere, LEVEL } from './music';
import { nameIn } from './names';
import { useRemoveOwn } from './own';
import { WhoseIsIt } from './WhoseIsIt';

interface Change {
  on?: Record<string, boolean>;
  level?: Sound['level'];
  terms?: Record<string, Terms>;
}

/** Everything there is to listen to. What is ticked may be laid on the film, any number of it, and nothing else. */
export function MusicList({
  v,
  sound,
  busy,
  fitting,
}: {
  v: FlightView;
  sound: SoundView;
  /** Claude is at work on the music. */
  fitting: boolean;
  /** The flight has work that may need these files. */
  busy: boolean;
}) {
  const list = useRef<HTMLFieldSetElement>(null);
  const save = useMutation({
    mutationFn: (to: Change) => call('PUT', `${flightUrl(v.id)}/sound`, to),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.flight(v.id) }),
  });
  const remove = useRemoveOwn(v.id);
  /** One at a time is heard. */
  const only = (playing: HTMLAudioElement) => {
    for (const a of list.current?.querySelectorAll('audio') ?? []) if (a !== playing) a.pause();
  };
  /** Files of the user's that they have not said the origin of. One answer does for all of them. */
  const asking = sound.tracks.filter((t) => t.kind === 'own' && !t.licence);
  return (
    <>
      {save.error && <Trouble>{errorText(save.error)}</Trouble>}
      {remove.error && <Trouble>It was not removed. {errorText(remove.error)}</Trouble>}
      <p role="status" className="only-spoken">
        {remove.isSuccess ? 'Moved to the Recycle Bin' : ''}
      </p>
      {asking.length > 0 && (
        <Panel
          icon="music"
          title={asking.length === 1 ? 'A new file' : `${asking.length} new files`}
        >
          <p className="wrap">{asking.map((t) => t.title).join(', ')}</p>
          <WhoseIsIt
            key={asking.map((t) => t.id).join('/')}
            id="new"
            what="music"
            count={asking.length}
            now={{ licence: null, credit: '' }}
            open
            busy={save.isPending}
            save={(terms) => {
              save.mutate({
                on: Object.fromEntries(asking.map((t) => [t.id, true])),
                terms: Object.fromEntries(asking.map((t) => [t.id, terms])),
              });
            }}
          />
        </Panel>
      )}
      {sound.use.length > 0 && <Plays v={v} sound={sound} fitting={fitting} />}
      <fieldset className="tracks" ref={list}>
        <legend>Music for the film</legend>
        {sound.tracks.length > 0 && (
          <p className="quiet">
            Tick as many as you like: they are cut and joined to follow the flight. With none, the
            film keeps its own sound.
          </p>
        )}
        {sound.tracks.map((t) => (
          <div key={t.id} className={`tune ${sound.use.includes(t.id) ? 'on' : ''}`}>
            <label>
              <input
                type="checkbox"
                checked={sound.use.includes(t.id)}
                disabled={t.licence === null || save.isPending}
                onChange={(e) => {
                  save.mutate({ on: { [t.id]: e.target.checked } });
                }}
              />
              <span>
                <strong className="wrap">{t.title}</strong>
                <span className="quiet wrap">{fromWhere(t)}</span>
                {sound.left[t.id] !== undefined && (
                  <span className="quiet wrap">Not in the film: {sound.left[t.id]}</span>
                )}
              </span>
            </label>
            <audio
              controls
              preload="none"
              aria-label={`Listen to ${t.title}`}
              src={media(v.id, t.file, Math.round(t.at))}
              onPlay={(e) => {
                only(e.currentTarget);
              }}
            />
            {t.page && (
              <a className="wrap" href={t.page} target="_blank" rel="noreferrer">
                Its page and licence
              </a>
            )}
            {t.kind === 'own' && (
              <Key
                icon="trash"
                look="quiet"
                aria-label={`Remove ${t.title}`}
                title="Moves the file to the Recycle Bin"
                disabled={busy || remove.isPending}
                onClick={() => {
                  remove.mutate(t.id);
                }}
              >
                {remove.isPending && remove.variables === t.id ? 'Removing' : 'Remove'}
              </Key>
            )}
            {t.kind === 'own' && t.licence !== null && (
              <WhoseIsIt
                key={`${t.licence} ${t.credit}`}
                id={t.id}
                what="music"
                now={t}
                open={false}
                busy={save.isPending}
                save={(terms) => {
                  save.mutate({ terms: { [t.id]: terms } });
                }}
              />
            )}
          </div>
        ))}
      </fieldset>
      {sound.tracks.length === 0 && (
        <p className="quiet">
          Nothing to listen to yet. Add your files, as many as you like, or ask Claude what would
          fit, search or compose.
        </p>
      )}
      {sound.use.length > 0 && (
        <Choice
          legend="How loud it is"
          name="level"
          options={LEVEL}
          value={sound.level}
          choose={(level) => {
            save.mutate({ level });
          }}
        />
      )}
    </>
  );
}

/** What is heard when. Nobody is asked for it: Claude chooses, and the mix cuts the tracks to it. */
function Plays({ v, sound, fitting }: { v: FlightView; sound: SoundView; fitting: boolean }) {
  const { cut } = v;
  const title = (id: string | null) =>
    id === null ? 'The flight alone' : (sound.tracks.find((t) => t.id === id)?.title ?? 'Music');
  /** The clip a part begins with. */
  const begins = (at: number) => {
    const clip = sound.starts.find((s) => Math.abs(s.at - at) < 0.05)?.clip;
    return cut && clip ? nameIn(v, cut, clip) : '';
  };
  return (
    <section className="stack" aria-labelledby="plays">
      <h2 id="plays">How it follows the flight</h2>
      {sound.waiting.length > 0 && (
        <p>
          {fitting
            ? 'Claude is fitting your music to the film.'
            : 'Not all of your music is fitted to the film yet. Until then the tracks take turns.'}
        </p>
      )}
      <ol className="plays" aria-label="How the music follows the flight">
        {sound.parts.map((p) => (
          <li key={p.at}>
            <span className="quiet">
              {clock(p.at)}–{clock(p.to)}
            </span>
            <span>
              <strong className="wrap">{title(p.track)}</strong>
              <span className="quiet wrap">
                {sound.parts.length === 1
                  ? 'The whole film. It is cut or repeated to fit.'
                  : [begins(p.at) && `From: ${begins(p.at)}`, p.why].filter(Boolean).join('. ')}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
