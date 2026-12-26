import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { FlightView, Sound, SoundView, Terms, Track } from '@flight-studio/core';
import { call, flightUrl, keys, media, queries } from '../shared/api';
import { Choice } from '../shared/Choice';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { fromWhere, LEVEL, LICENCE } from './music';

interface Change {
  music?: string | null;
  level?: Sound['level'];
  terms?: Terms;
}

/** Everything there is to listen to. The user's choice is what may be laid on the film, and nothing else. */
export function MusicList({ v, sound }: { v: FlightView; sound: SoundView }) {
  /** A file of the user's that is chosen, and not yet said whose it is. */
  const [asking, setAsking] = useState<string | null>(null);
  const list = useRef<HTMLFieldSetElement>(null);
  const save = useMutation({
    mutationFn: (to: Change) => call('PUT', `${flightUrl(v.id)}/sound`, to),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.flight(v.id) });
      setAsking(null);
    },
  });
  const choose = (t: Track | null) => {
    if (t?.kind === 'own' && !t.licence) setAsking(t.id);
    else {
      setAsking(null);
      save.mutate({ music: t?.id ?? null });
    }
  };
  /** One at a time is heard. */
  const only = (playing: HTMLAudioElement) => {
    for (const a of list.current?.querySelectorAll('audio') ?? []) if (a !== playing) a.pause();
  };
  const now = asking ?? sound.music;
  return (
    <>
      {save.error && <Trouble>{errorText(save.error)}</Trouble>}
      <fieldset className="tracks" ref={list}>
        <legend>Listen, and choose the music</legend>
        <label className={now === null ? 'on' : ''}>
          <input
            type="radio"
            name="music"
            checked={now === null}
            onChange={() => {
              choose(null);
            }}
          />
          <span>
            <strong>No music</strong>
            <span className="quiet">The film keeps the sound of the flight.</span>
          </span>
        </label>
        {sound.tracks.map((t) => (
          <div key={t.id} className={`tune ${now === t.id ? 'on' : ''}`}>
            <label>
              <input
                type="radio"
                name="music"
                checked={now === t.id}
                onChange={() => {
                  choose(t);
                }}
              />
              <span>
                <strong className="wrap">{t.title}</strong>
                <span className="quiet wrap">{fromWhere(t)}</span>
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
            {t.kind === 'own' && now === t.id && (
              <WhoseIsIt
                key={t.id}
                track={t}
                open={asking === t.id}
                busy={save.isPending}
                save={(terms) => {
                  save.mutate({ music: t.id, terms });
                }}
              />
            )}
          </div>
        ))}
      </fieldset>
      {sound.tracks.length === 0 && (
        <p className="quiet">
          Nothing to listen to yet. Ask Claude what would fit, then add a file, search or compose.
        </p>
      )}
      {sound.music !== null && (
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

/** Whose a file is decides what the video may be used for, and what its description must say. */
function WhoseIsIt({
  track,
  open,
  busy,
  save,
}: {
  track: Track;
  open: boolean;
  busy: boolean;
  save: (t: Terms) => void;
}) {
  const [licence, setLicence] = useState<Terms['licence'] | undefined>(
    LICENCE.find((l) => l.id === track.licence)?.id,
  );
  const [credit, setCredit] = useState(track.credit);
  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (licence) save({ licence, credit });
      }}
    >
      <Choice
        legend="Where is this music from?"
        name={`licence-${track.id}`}
        options={LICENCE}
        value={licence}
        choose={setLicence}
      />
      {licence === 'cc-by' && (
        <Field label="The credit it asks for" hint="It goes into the description of your video.">
          <input
            value={credit}
            maxLength={500}
            onChange={(e) => {
              setCredit(e.target.value);
            }}
          />
        </Field>
      )}
      <Key
        type="submit"
        look="main"
        disabled={busy || !licence || (licence === 'cc-by' && !credit.trim())}
      >
        Use this music
      </Key>
    </form>
  );
  return open ? (
    form
  ) : (
    <details>
      <summary>Change where it is from</summary>
      {form}
    </details>
  );
}
