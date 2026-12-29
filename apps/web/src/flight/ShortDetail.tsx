import { useState } from 'react';
import type { FlightView, Short, ShortClip, ShortProblem, ShortView } from '@flight-studio/core';
import { media } from '../shared/api';
import { clock } from '../shared/format';
import { tabPanel, Tabs, useTab } from '../shared/Tabs';
import { Key, Trouble } from '../shared/ui';
import { useWidth } from '../shared/use-media';
import { Framed } from './Framed';
import { FileKey } from './PostList';
import { ShortStrip } from './ShortStrip';
import { Shot } from './Shot';
import { TextField } from './TextField';
import { Words } from './Words';

/** From here on the shots and the words to post stand side by side. */
const BOTH = 900;

/** What Claude proposes for a Short. */
export interface Proposed {
  /** With the ticked changes; null while the one there is is shown. */
  readonly to: Short | null;
  readonly seconds: number;
  readonly problems: readonly ShortProblem[];
  readonly changed: ReadonlySet<string>;
}

/** The chosen Short: its picture, what can be done with it, and one shot of it at a time. */
export function ShortDetail({
  v,
  s: mine,
  view,
  proposed,
  shot,
  pick,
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
  /** The chosen shot. Empty: none was asked for, so the video plays once there is one. */
  shot: string;
  pick: (shot: string) => void;
  apps: readonly string[];
  music: boolean;
  /** Why there can be no end screen; empty when there can. */
  noBranding: string;
  busy: boolean;
  /** No key beside the list makes this one too, so its own stands out. */
  alone: boolean;
  change: (to: Partial<Short>) => void;
  make: () => void;
  remove: () => void;
}) {
  const [part, setPart] = useState(0.5);
  // As Claude's changes would make it: to look at, not to edit.
  const after = proposed?.to ?? null;
  const s = after ?? mine;
  const problems = (after ? proposed?.problems : view?.problems) ?? [];
  const on = Math.max(
    0,
    s.clips.findIndex((c) => c.id === shot),
  );
  const c = s.clips[on];
  const at = c ? c.in + (c.out - c.in) * part : 0;
  const file = after ? null : (view?.file ?? null);
  const film = file !== null && shot === '';
  return (
    <>
      <section className="short-see" aria-label={`Picture of ${s.name}`}>
        {film ? (
          <video
            className="upright"
            controls
            playsInline
            preload="metadata"
            aria-label={`The Short ${s.name}`}
            src={media(v.id, file, Math.round(view?.at ?? 0))}
          />
        ) : (
          c && <Framed id={v.id} c={c} at={at} />
        )}
        {file !== null && (
          <div className="tabs" role="group" aria-label="What is shown">
            <button
              type="button"
              aria-pressed={film}
              onClick={() => {
                pick('');
              }}
            >
              Video
            </button>
            <button
              type="button"
              aria-pressed={!film}
              onClick={() => {
                pick(c?.id ?? '');
              }}
            >
              Shots
            </button>
          </div>
        )}
        {!film && c && (
          <label className="field">
            <span>Look through shot {on + 1}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={part}
              aria-valuetext={clock(at)}
              onChange={(e) => {
                setPart(Number(e.target.value));
              }}
            />
          </label>
        )}
        {!after && <Ticks {...{ v, s, music, noBranding, change }} />}
      </section>
      <section className="short-head" aria-labelledby="short-name">
        <h3 id="short-name" className="wrap">
          {s.name}
        </h3>
        <p className="quiet">
          <span className="time">{clock((after ? proposed?.seconds : view?.seconds) ?? 0)}</span>
          {!after && (
            <>
              {' · '}
              {!view?.file
                ? 'Not made yet'
                : view.current
                  ? 'The video is up to date'
                  : 'Something changed since the video was made'}
            </>
          )}
        </p>
        {!after && s.why && <p>{s.why}</p>}
        {!after && (
          <>
            <Keys
              {...{ v, s, view, alone, make, remove }}
              busy={busy || problems.some((p) => p.stops)}
            />
          </>
        )}
      </section>
      <div className="short-work stack">
        <Problems list={problems} />
        {after ? (
          <>
            <ShortStrip
              id={v.id}
              s={s}
              on={on}
              needs={new Set(problems.map((p) => p.clip))}
              changed={proposed?.changed}
              press={pick}
            />
            {s.caption && <p className="wrap">{s.caption}</p>}
            {s.tags.length > 0 && (
              <p className="quiet wrap">{s.tags.map((t) => hash(t)).join(' ')}</p>
            )}
          </>
        ) : (
          <Edit
            {...{ v, s, view, problems, apps, on, at, change }}
            changed={proposed?.changed}
            press={pick}
          />
        )}
      </div>
    </>
  );
}

const hash = (tag: string) => `#${tag.replace(/^#/, '')}`;

function Keys({
  v,
  s,
  view,
  busy,
  alone,
  make,
  remove,
}: {
  v: FlightView;
  s: Short;
  view: ShortView | undefined;
  busy: boolean;
  alone: boolean;
  make: () => void;
  remove: () => void;
}) {
  const [sure, setSure] = useState(false);
  return (
    <div className="row">
      {!view?.current && (
        <Key
          icon="film"
          {...(alone ? { look: 'main' as const } : {})}
          aria-label={`${view?.file ? 'Make the video again' : 'Make the video'}: ${s.name}`}
          disabled={busy}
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
        <Key onClick={remove}>{view?.file ? 'Yes, delete it and its video' : 'Yes, delete it'}</Key>
      )}
    </div>
  );
}

function Ticks({
  v,
  s,
  music,
  noBranding,
  change,
}: {
  v: FlightView;
  s: Short;
  music: boolean;
  noBranding: string;
  change: (to: Partial<Short>) => void;
}) {
  return (
    <>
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
    </>
  );
}

/** Its shots, and the words to post it with: side by side, or as two tabs. */
function Edit({
  v,
  s,
  view,
  problems,
  apps,
  on,
  at,
  changed,
  change,
  press,
}: {
  v: FlightView;
  s: Short;
  view: ShortView | undefined;
  problems: readonly ShortProblem[];
  apps: readonly string[];
  on: number;
  /** The moment in the picture. */
  at: number;
  changed: ReadonlySet<string> | undefined;
  change: (to: Partial<Short>) => void;
  press: (shot: string) => void;
}) {
  const [box, width] = useWidth();
  const [open, setOpen] = useTab(['shots', 'words'], { part: 'edit' });
  const both = width >= BOTH;
  const c = s.clips[on];
  const set = (to: Partial<ShortClip>) => {
    change({ clips: s.clips.map((x, n) => (n === on ? { ...x, ...to } : x)) });
  };
  const count = `${s.clips.length} ${s.clips.length === 1 ? 'shot' : 'shots'}`;
  const needs = new Set(problems.map((p) => p.clip));
  const shots = (
    <>
      <ShortStrip {...{ on, needs, changed, press }} id={v.id} s={s} />
      {c && (
        <Shot
          key={c.id}
          {...{ v, c, at, set }}
          n={on + 1}
          app={apps.includes(c.seg)}
          {...(s.clips.length > 2
            ? {
                remove: () => {
                  change({ clips: s.clips.filter((_, n) => n !== on) });
                },
              }
            : {})}
        />
      )}
    </>
  );
  const words = <PostWords s={s} credit={view?.credit ?? ''} change={change} />;
  return (
    <div className={both ? 'short-both' : 'stack'} ref={box}>
      {both ? (
        <>
          <section className="stack" aria-label="Shots">
            <h4>{count}</h4>
            {shots}
          </section>
          <section className="stack" aria-label="Words to post it with">
            <h4>Words to post it with</h4>
            {words}
          </section>
        </>
      ) : (
        <>
          <Tabs
            label="What to change"
            part="edit"
            stays="no"
            open={open}
            onOpen={setOpen}
            tabs={[
              {
                id: 'shots',
                name: count,
                icon: 'film',
                needs: s.clips.some((_, i) => needs.has(i)) && 'something to put right',
              },
              { id: 'words', name: 'Words to post it with', icon: 'pen' },
            ]}
          />
          <div {...tabPanel(open, 'edit')} className="stack">
            {open === 'shots' ? shots : words}
          </div>
        </>
      )}
    </div>
  );
}

function PostWords({
  s,
  credit,
  change,
}: {
  s: Short;
  credit: string;
  change: (to: Partial<Short>) => void;
}) {
  const post = [s.caption, s.tags.map((t) => hash(t)).join(' '), credit]
    .filter(Boolean)
    .join('\n\n');
  return (
    <>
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
    </>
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
