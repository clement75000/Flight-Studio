import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { MUSIC_STYLES, type Job, type MusicBrief } from '@flight-studio/core';
import { flightUrl, keys, post, queries, sendFile, useOnPc } from '../shared/api';
import { Fold } from '../shared/Fold';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { Words } from './Words';

/** Claude's idea: what the music should be, and the words to look for it with, here or on any site. */
export function Suggest({
  brief,
  open,
  busy,
  error,
  ask,
}: {
  brief: MusicBrief | null;
  open: boolean;
  busy: boolean;
  error: unknown;
  ask: (text: string) => void;
}) {
  const [text, setText] = useState('');
  return (
    <Fold panel as="h2" icon="music" title="What would fit" open={open}>
      {brief ? (
        <>
          <p>{brief.say}</p>
          <p>
            <strong>Search for it with these words</strong>, here or on the site you use:
          </p>
          <Words words={brief.search} />
        </>
      ) : (
        <p>
          Claude looks at your cut and says what music suits it, with words to search for and styles
          to compose.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <Field label="What do you have in mind? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="Warm and quiet, no drums"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(brief ? {} : { look: 'main' as const })}
          disabled={busy}
        >
          {brief ? 'Ask Claude again' : 'Ask Claude'}
        </Key>
      </form>
      {error !== null && <Trouble>{errorText(error)}</Trouble>}
      <Usual of={[{ kind: 'Music' }]} />
    </Fold>
  );
}

/** Claude has several tracks follow the story. It does so by itself for a new one; here the user can say more. */
export function Fitting({ id, waiting, busy }: { id: string; waiting: boolean; busy: boolean }) {
  const [text, setText] = useState('');
  const fit = useMutation({
    mutationFn: () => post<Job>(`${flightUrl(id)}/sound/fit`, { text }),
    onSuccess: () => {
      setText('');
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  return (
    <Fold panel as="h2" icon="scissors" title="How it is fitted" open={waiting}>
      <p>
        Claude chooses which track carries which part of the flight. It goes by their tempo and
        loudness, and by the pace of your cut.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fit.mutate();
        }}
      >
        <Field label="What should be different? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="Keep the big one for the landing"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(waiting ? { look: 'main' as const } : {})}
          disabled={busy || fit.isPending}
        >
          {waiting ? 'Fit my music' : 'Fit my music again'}
        </Key>
      </form>
      {fit.error && <Trouble>{errorText(fit.error)}</Trouble>}
      <Usual of={[{ kind: 'Fitting music' }]} />
    </Fold>
  );
}

const TYPES = '.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus';
/** The user's own files: chosen here, dropped here, or put in the flight's folder by hand. */
export function AddOwn({ id, kind }: { id: string; kind: 'own' | 'effects' }) {
  const onPc = useOnPc();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const add = useMutation({
    mutationFn: async (files: readonly File[]) => {
      for (const f of files)
        await sendFile(`${flightUrl(id)}/music?kind=${kind}&name=${encodeURIComponent(f.name)}`, f);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.flight(id) }),
  });
  const open = useMutation({ mutationFn: () => post(`${flightUrl(id)}/music-folder`, { kind }) });
  const take = (files: FileList | null) => {
    if (files?.length) add.mutate([...files]);
  };
  return (
    <Panel
      id={kind === 'own' ? 'your-music' : 'your-sounds'}
      icon="folder"
      title={kind === 'own' ? 'Your own music' : 'Your sounds'}
    >
      <div
        className={`drop stack ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!add.isPending) take(e.dataTransfer.files);
        }}
      >
        <p>
          {onPc ? 'Drop a file here, choose one, or put it in the folder.' : 'Choose a file.'} MP3,
          M4A, WAV, FLAC, OGG or OPUS.
        </p>
        <p className="quiet">
          {kind === 'own'
            ? 'As many as you like, of any length: they are cut and joined to follow the flight.'
            : 'Any length, with one take or several: the piece that fits is cut out.'}
        </p>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={TYPES}
          aria-label={kind === 'own' ? 'Music files' : 'Sound files'}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="row">
          <Key icon="folder" disabled={add.isPending} onClick={() => input.current?.click()}>
            {add.isPending ? 'Adding' : 'Choose a file'}
          </Key>
          {onPc && (
            <Key
              icon="folder"
              look="quiet"
              onClick={() => {
                open.mutate();
              }}
            >
              Open the folder
            </Key>
          )}
        </div>
      </div>
      <p role="status" className="only-spoken">
        {add.isSuccess ? 'Added to the list' : ''}
      </p>
      {(add.error ?? open.error) && <Trouble>{errorText(add.error ?? open.error)}</Trouble>}
    </Panel>
  );
}

/** Starts a job of this page. */
const useStart = (id: string, what: 'samples' | 'search') =>
  useMutation({
    mutationFn: (body: object) => post<Job>(`${flightUrl(id)}/${what}`, body),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });

export function Search({
  id,
  words,
  open,
  busy,
}: {
  id: string;
  words: readonly string[];
  open: boolean;
  busy: boolean;
}) {
  const [text, setText] = useState(words[0] ?? '');
  const start = useStart(id, 'search');
  return (
    <Fold panel as="h2" icon="search" title="Free music" open={open}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate({ text });
        }}
      >
        <Field
          label="Search for"
          hint="In English: an instrument, a mood, a genre. The words go to Openverse, Internet Archive and Wikimedia Commons."
        >
          <input
            value={text}
            maxLength={120}
            list="music-words"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <datalist id="music-words">
          {words.map((w) => (
            <option key={w} value={w} />
          ))}
        </datalist>
        <Key
          icon="search"
          type="submit"
          disabled={busy || start.isPending || text.trim().length < 2}
        >
          Search
        </Key>
      </form>
      {start.error && <Trouble>{errorText(start.error)}</Trouble>}
    </Fold>
  );
}

export function Compose({
  id,
  brief,
  busy,
}: {
  id: string;
  brief: MusicBrief | null;
  busy: boolean;
}) {
  const start = useStart(id, 'samples');
  return (
    <Fold panel as="h2" icon="music" title="Music made for this film">
      <p>
        {brief
          ? `Short samples to listen to: ${brief.styles.map((s) => MUSIC_STYLES[s].toLowerCase()).join(', ')}.`
          : 'Short samples in three styles.'}{' '}
        The ones you tick are composed for the film when you render. They are made on this PC and
        cost nothing.
      </p>
      <Key
        icon="music"
        disabled={busy || start.isPending}
        onClick={() => {
          start.mutate({});
        }}
      >
        Compose samples
      </Key>
      {start.error && <Trouble>{errorText(start.error)}</Trouble>}
    </Fold>
  );
}
