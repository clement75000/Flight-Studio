import { useState } from 'react';
import type { FlightView, Short, ShortClip, ShortProblem, ShortView } from '@flight-studio/core';
import { media } from '../shared/api';
import { clock } from '../shared/format';
import { Key, Trouble } from '../shared/ui';
import { FileKey } from './PostList';
import { Framed } from './Framed';
import type { Goal } from './review';
import { ShortStrip } from './ShortStrip';
import { Shot } from './Shot';
import { TextField } from './TextField';
import { Words } from './Words';

/** What Claude proposes for a Short. */
export interface Proposed {
  /** With the ticked changes; null while the one there is is shown. */
  readonly to: Short | null;
  readonly seconds: number;
  readonly problems: readonly ShortProblem[];
  readonly changed: ReadonlySet<string>;
  readonly goal: Goal | null;
}

/** One Short: how it looks, what it says, its shots, and the video made of it. */
export function ShortCard({
  v,
  s,
  view,
  proposed,
  apps,
  music,
  noBranding,
  busy,
  alone,
  change,
  make,
  remove,
}: {
  v: FlightView;
  s: Short;
  view: ShortView | undefined;
  proposed: Proposed | null;
  apps: readonly string[];
  music: boolean;
  /** Why there can be no end screen; empty when there can. */
  noBranding: string;
  busy: boolean;
  /** No key above the list makes this one too, so its own stands out. */
  alone: boolean;
  change: (to: Partial<Short>) => void;
  make: () => void;
  remove: () => void;
}) {
  const [sure, setSure] = useState(false);
  if (proposed?.to) return <After v={v} proposed={proposed} s={proposed.to} />;
  const problems = view?.problems ?? [];
  const stopped = problems.some((p) => p.stops);
  const [first] = s.clips;
  const set = (i: number, to: Partial<ShortClip>) => {
    change({ clips: s.clips.map((c, n) => (n === i ? { ...c, ...to } : c)) });
  };
  const post = [s.caption, s.tags.map((t) => `#${t.replace(/^#/, '')}`).join(' '), view?.credit]
    .filter(Boolean)
    .join('\n\n');
  return (
    <li className="panel short">
      <div className="short-picture">
        {view?.file ? (
          <video
            className="upright"
            controls
            preload="metadata"
            aria-label={`The Short ${s.name}`}
            src={media(v.id, view.file, Math.round(view.at))}
          />
        ) : (
          first && <Framed id={v.id} c={first} at={(first.in + first.out) / 2} />
        )}
      </div>
      <div className="stack short-words">
        <h3 className="wrap">{s.name}</h3>
        <p className="quiet">
          <span className="time">{clock(view?.seconds ?? 0)}</span>
          {' · '}
          {!view?.file
            ? 'Not made yet'
            : view.current
              ? 'The video is up to date'
              : 'Something changed since the video was made'}
        </p>
        {s.why && <p>{s.why}</p>}
        {proposed && <ShortStrip id={v.id} s={s} changed={proposed.changed} goal={proposed.goal} />}
        <Problems list={problems} />
        <div className="row">
          {!view?.current && (
            <Key
              icon="film"
              {...(alone ? { look: 'main' as const } : {})}
              aria-label={`${view?.file ? 'Make the video again' : 'Make the video'}: ${s.name}`}
              disabled={busy || stopped}
              onClick={make}
            >
              {view?.file ? 'Make the video again' : 'Make the video'}
            </Key>
          )}
          {view?.file && <FileKey id={v.id} path={view.file} at={view.at} name={s.name} />}
          <Key
            icon={sure ? 'undo' : 'trash'}
            look="quiet"
            aria-label={`${sure ? 'Keep' : 'Delete'} ${s.name}`}
            onClick={() => {
              setSure(!sure);
            }}
          >
            {sure ? 'Keep it' : 'Delete'}
          </Key>
          {sure && (
            <Key onClick={remove}>
              {view?.file ? 'Yes, delete it and its video' : 'Yes, delete it'}
            </Key>
          )}
        </div>
        <details>
          <summary>
            {s.clips.length} {s.clips.length === 1 ? 'shot' : 'shots'}
          </summary>
          <ol className="folds" aria-label={`Shots of ${s.name}`}>
            {s.clips.map((c, i) => (
              <Shot
                key={i}
                v={v}
                c={c}
                n={i + 1}
                app={apps.includes(c.seg)}
                needs={problems.some((p) => p.clip === i)}
                set={(to) => {
                  set(i, to);
                }}
                {...(s.clips.length > 2
                  ? {
                      remove: () => {
                        change({ clips: s.clips.filter((_, n) => n !== i) });
                      },
                    }
                  : {})}
              />
            ))}
          </ol>
        </details>
        <details>
          <summary>Words to post it with</summary>
          <div className="stack">
            <TextField
              label="Title"
              value={s.name}
              max={100}
              needed
              set={(name) => {
                change({ name });
              }}
            />
            <TextField
              label="Text under it"
              value={s.caption}
              max={2000}
              long
              set={(caption) => {
                change({ caption });
              }}
            />
            <TextField
              label="Tags, with spaces between them"
              value={s.tags.join(' ')}
              max={500}
              set={(text) => {
                change({
                  tags: text
                    .split(/[\s,#]+/)
                    .filter(Boolean)
                    .slice(0, 15)
                    .map((t) => t.slice(0, 60)),
                });
              }}
            />
            <Words words={[s.name, ...(post ? [post] : [])]} />
          </div>
        </details>
        <div className="row short-ticks">
          <label className="tick">
            <input
              type="checkbox"
              checked={s.branding}
              disabled={noBranding !== '' && !s.branding}
              onChange={(e) => {
                change({ branding: e.target.checked });
              }}
            />
            <span>
              {v.takes.some((t) => t.hasApp)
                ? 'With the app’s logo at the start and an end screen'
                : 'With an end screen'}
            </span>
          </label>
          {music && (
            <label className="tick">
              <input
                type="checkbox"
                checked={s.music}
                onChange={(e) => {
                  change({ music: e.target.checked });
                }}
              />
              <span>With the music of the film</span>
            </label>
          )}
        </div>
        {noBranding && <p className="quiet">{noBranding}</p>}
      </div>
    </li>
  );
}

function Problems({ list }: { list: readonly ShortProblem[] }) {
  if (!list.length) return null;
  return (
    <Trouble>
      <strong>
        {list.some((p) => p.stops) ? 'It can’t be made like this' : 'It could be stronger'}
      </strong>
      <ul>
        {list.map((p) => (
          <li key={`${p.clip} ${p.text}`}>
            {p.clip === null ? '' : `Shot ${p.clip + 1}: `}
            {p.text}
          </li>
        ))}
      </ul>
    </Trouble>
  );
}

/** The Short as Claude's changes would make it: to look at, not to edit. */
function After({ v, s, proposed }: { v: FlightView; s: Short; proposed: Proposed }) {
  const [first] = s.clips;
  return (
    <li className="panel short">
      <div className="short-picture">
        {first && <Framed id={v.id} c={first} at={(first.in + first.out) / 2} />}
      </div>
      <div className="stack short-words">
        <h3 className="wrap">{s.name}</h3>
        <p className="quiet time">{clock(proposed.seconds)}</p>
        <ShortStrip id={v.id} s={s} changed={proposed.changed} goal={proposed.goal} />
        <Problems list={proposed.problems} />
        {s.caption && <p className="wrap">{s.caption}</p>}
        {s.tags.length > 0 && (
          <p className="quiet wrap">{s.tags.map((t) => `#${t.replace(/^#/, '')}`).join(' ')}</p>
        )}
      </div>
    </li>
  );
}
