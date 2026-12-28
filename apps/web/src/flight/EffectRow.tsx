import { useRef, useState, type ReactNode } from 'react';
import type { Effect, EffectsView, Effects, FlightView, Placed } from '@flight-studio/core';
import { media } from '../shared/api';
import { Key } from '../shared/ui';
import { lane, LANE } from './sounds';
import { WhoseIsIt } from './WhoseIsIt';

type File = EffectsView['files'][number];
type Said = Effects['terms'][string];

/** What every sound with a file has: whose it is, and a way to be rid of it. */
export interface Owned {
  readonly v: FlightView;
  readonly file: File;
  readonly terms: Said | undefined;
  readonly say: (t: Said) => void;
  readonly remove: () => void;
  readonly removing: boolean;
  /** Something is at work that may need the file. */
  readonly busy: boolean;
}

/** One at a time is heard. */
const only = (playing: HTMLAudioElement) => {
  for (const a of playing.closest('.sounds')?.querySelectorAll('audio') ?? [])
    if (a !== playing) a.pause();
};

const RemoveFile = ({ file, remove, removing, busy }: Owned) => (
  <Key
    icon="trash"
    look="quiet"
    aria-label={`Remove the file ${file.name}`}
    title="Moves the file to the Recycle Bin"
    disabled={busy}
    onClick={remove}
  >
    {removing ? 'Removing' : 'Remove the file'}
  </Key>
);

/** A new file, and the one question about it. */
export function NewSound(own: Owned) {
  const { v, file, say } = own;
  return (
    <li className="panel">
      <div className="row">
        <h3 className="grow wrap">{file.name}</h3>
        <RemoveFile {...own} />
      </div>
      <p>Not in the film yet: say where the sound is from.</p>
      <audio
        controls
        preload="none"
        aria-label={`Listen to ${file.name}`}
        src={media(v.id, file.file, Math.round(file.at))}
        onPlay={(e) => {
          only(e.currentTarget);
        }}
      />
      <WhoseIsIt
        id={file.name}
        what="sound"
        now={{ licence: null, credit: '' }}
        open
        busy={false}
        save={say}
      />
    </li>
  );
}

/** A sound in a line or two: what is changed often is a key, the rest is folded away. */
export function SoundRow({
  name,
  own,
  wrong,
  text,
  why,
  loud,
  act,
  line,
}: {
  name: string;
  /** Null when its file is gone. */
  own: Owned | null;
  /** What keeps it, or a part of it, out of the film. */
  wrong?: string;
  /** Where it plays, or why it does not. */
  text: string;
  why?: string;
  loud?: ReactNode;
  /** Takes it out of the film, or back into it. */
  act?: ReactNode;
  /** Where it plays, drawn. */
  line?: ReactNode;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [plays, setPlays] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <li className="panel sound">
      <h3 className="wrap">{name}</h3>
      <div className="row sound-keys">
        {own && (
          <Key
            icon={plays ? 'pause' : 'play'}
            aria-label={`${plays ? 'Pause' : 'Listen to'} ${name}`}
            onClick={() => {
              const a = audio.current;
              if (!a) return;
              if (plays) a.pause();
              else {
                setBroken(false);
                a.play().catch((e: unknown) => {
                  // Paused before it began: nothing is wrong with the file.
                  if (!(e instanceof DOMException && e.name === 'AbortError')) setBroken(true);
                });
              }
            }}
          >
            {plays ? 'Pause' : 'Listen'}
          </Key>
        )}
        {loud}
      </div>
      {line}
      <div className="sound-where">
        {wrong && (
          <p className="sound-wrong">
            <span className="sign" aria-hidden="true">
              !
            </span>
            {wrong}
          </p>
        )}
        {broken && <p role="alert">This browser can’t play the file.</p>}
        {text && <p className="quiet wrap">{text}</p>}
      </div>
      {act}
      {own ? (
        <details>
          <summary aria-label={`More about ${name}`}>More</summary>
          <div className="stack">
            {why && <p>{why}</p>}
            {name !== own.file.name && <p className="quiet wrap">File: {own.file.name}</p>}
            <audio
              ref={audio}
              controls
              preload="none"
              aria-label={`Player for ${name}`}
              src={media(own.v.id, own.file.file, Math.round(own.file.at))}
              onPlay={(e) => {
                only(e.currentTarget);
                setPlays(true);
              }}
              onPause={() => {
                setPlays(false);
              }}
            />
            <WhoseIsIt
              key={`${own.terms?.licence ?? ''} ${own.terms?.credit ?? ''}`}
              id={own.file.name}
              what="sound"
              now={{ licence: own.terms?.licence ?? null, credit: own.terms?.credit ?? '' }}
              open={!own.terms}
              busy={false}
              save={own.say}
            />
            <RemoveFile {...own} />
          </div>
        </details>
      ) : (
        why && <p className="sound-why">{why}</p>
      )}
    </li>
  );
}

/** The film from its start to its end, with the clips it is made of and where a sound is heard. */
export function Lane({ of, film }: { of: Effect; film: readonly Placed[] }) {
  const { joins, plays } = lane(of, film);
  if (!plays.length) return null;
  const high = of.role === 'once' ? 12 : 6;
  return (
    <svg
      className="lane"
      viewBox={`0 0 ${LANE} 12`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={joins.map((x) => `M${x} 0V12`).join('')} />
      {plays.map((p, i) => (
        <rect key={i} x={p.x} width={p.width} y={12 - high} height={high} />
      ))}
    </svg>
  );
}
