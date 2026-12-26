import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { MUSIC_STYLES, type Job, type MusicBrief } from '@flight-studio/core';
import { copyText } from '../shared/copy';
import { flightUrl, keys, post, queries, sendFile, useOnPc } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';

/** Claude's idea: what the music should be, and the words to look for it with, here or on any site. */
export function Suggest({
  brief,
  busy,
  error,
  ask,
}: {
  brief: MusicBrief | null;
  busy: boolean;
  error: unknown;
  ask: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <Panel title="What would fit">
      {brief ? (
        <>
          <p>{brief.say}</p>
          <p>
            <strong>Search for it with these words</strong>, here or on the site you use:
          </p>
          <ul className="words">
            {brief.search.map((w) => (
              <li key={w}>
                <span className="grow wrap">{w}</span>
                <Key
                  aria-label={`Copy “${w}”`}
                  onClick={() => {
                    copyText(w).then(
                      () => {
                        setCopied(w);
                        setFailed(false);
                      },
                      () => {
                        setFailed(true);
                      },
                    );
                  }}
                >
                  {copied === w ? 'Copied' : 'Copy'}
                </Key>
              </li>
            ))}
          </ul>
          {failed && (
            <Trouble>
              This browser did not let the page copy. Select the words and copy them.
            </Trouble>
          )}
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
        <Key type="submit" {...(brief ? {} : { look: 'main' as const })} disabled={busy}>
          {brief ? 'Ask Claude again' : 'Ask Claude'}
        </Key>
      </form>
      {error !== null && <Trouble>{errorText(error)}</Trouble>}
      <Usual of={[{ kind: 'Music' }]} />
    </Panel>
  );
}

const TYPES = '.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus';
/** The user's own files: chosen here, dropped here, or put in the flight's folder by hand. */
export function AddOwn({ id }: { id: string }) {
  const onPc = useOnPc();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const add = useMutation({
    mutationFn: async (files: readonly File[]) => {
      for (const f of files)
        await sendFile(`${flightUrl(id)}/music?name=${encodeURIComponent(f.name)}`, f);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.sound(id) }),
  });
  const open = useMutation({ mutationFn: () => post(`${flightUrl(id)}/music-folder`) });
  const take = (files: FileList | null) => {
    if (files?.length) add.mutate([...files]);
  };
  return (
    <Panel title="Your own music">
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
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={TYPES}
          aria-label="Music files"
          onChange={(e) => {
            take(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="row">
          <Key disabled={add.isPending} onClick={() => input.current?.click()}>
            {add.isPending ? 'Adding' : 'Choose a file'}
          </Key>
          {onPc && (
            <Key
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
  busy,
}: {
  id: string;
  words: readonly string[];
  busy: boolean;
}) {
  const [text, setText] = useState(words[0] ?? '');
  const start = useStart(id, 'search');
  return (
    <Panel title="Free music">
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
        <Key type="submit" disabled={busy || start.isPending || text.trim().length < 2}>
          Search
        </Key>
      </form>
      {start.error && <Trouble>{errorText(start.error)}</Trouble>}
    </Panel>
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
    <Panel title="Music made for this film">
      <p>
        {brief
          ? `Short samples to listen to: ${brief.styles.map((s) => MUSIC_STYLES[s].toLowerCase()).join(', ')}.`
          : 'Short samples in three styles.'}{' '}
        The one you choose is composed for the whole film when you render. It is made on this PC and
        costs nothing.
      </p>
      <Key
        disabled={busy || start.isPending}
        onClick={() => {
          start.mutate({});
        }}
      >
        Compose samples
      </Key>
      {start.error && <Trouble>{errorText(start.error)}</Trouble>}
    </Panel>
  );
}
