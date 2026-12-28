import { useState, type ReactNode } from 'react';
import {
  clipSeconds,
  screenSeconds,
  shotsOf,
  type Cut,
  type FlightView,
  type Problem,
} from '@flight-studio/core';
import { clock, readClock } from '../shared/format';
import { Key } from '../shared/ui';
import { useEditor } from './editor';
import type { Edits } from './edits';
import { shotsIn } from './Ends';
import { nameIn } from './names';
import { clipOf } from './ruler';

/** Under the picture: the edges of the selected clip and Split, the edits made most. */
export function ClipRow({
  v,
  cut,
  e,
  problems,
  named,
  keys,
}: {
  v: FlightView;
  cut: Cut;
  e: Edits;
  problems: readonly Problem[];
  /** No list of the clips is on show, which says which one this is. */
  named: boolean;
  /** What opens the rest. Null where that is beside the picture. */
  keys: ReactNode;
}) {
  const selected = useEditor((s) => s.selected);
  const id = clipOf(cut, selected) ? selected : 'intro';
  const c = clipOf(cut, id) ?? cut.intro;
  const end = id === 'intro' || id === 'outro';
  const many = end && shotsOf(cut, id).length > 0;
  const wrong = problems.some((x) => x.clip === (end ? null : id));
  return (
    <div className="clip-row" role="group" aria-label="The selected clip">
      {(named || many) && (
        <p className="clip-what">
          {wrong && (
            <span className="sign" role="img" aria-label="Has a problem">
              !
            </span>
          )}
          {named && <strong>{nameIn(v, cut, id)}</strong>}
          <span className="quiet time">
            <span className="only-spoken">Lasts </span>
            {clock(many ? screenSeconds(cut, id) : clipSeconds(c), true)}
          </span>
          {many && <span className="quiet">{shotsIn(cut, id)}</span>}
        </p>
      )}
      {!many && (
        <Edge
          key={`in ${id}`}
          name="Footage from"
          label="Footage"
          value={c.in}
          side="in"
          id={id}
          e={e}
        />
      )}
      {!many && (
        <Edge
          key={`out ${id}`}
          name="Footage to"
          label="to"
          value={c.out}
          side="out"
          id={id}
          e={e}
        />
      )}
      <span className="grow" />
      {!end && (
        <Key icon="scissors" title="Split here (S)" aria-keyshortcuts="S" onClick={e.split}>
          Split
        </Key>
      )}
      {keys}
    </div>
  );
}

/** One edge, as a time in the raw footage: the timeline beside it counts the film. */
function Edge({
  name,
  label,
  value,
  side,
  id,
  e,
}: {
  name: string;
  label: string;
  value: number;
  side: 'in' | 'out';
  id: string;
  e: Edits;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const set = (to: number) => {
    e.edge(id, side, to);
  };
  const done = () => {
    if (draft !== null && draft !== clock(value, true)) {
      const t = readClock(draft);
      if (t === null) e.say('Write a time in minutes and seconds, such as 8:23.');
      else set(t);
    }
    setDraft(null);
  };
  return (
    <div className="edge" role="group" aria-label={name}>
      <Key
        aria-label={`${name}: one second earlier`}
        onClick={() => {
          set(value - 1);
        }}
      >
        −1 s
      </Key>
      <label>
        <span className="quiet">{label}</span>
        <input
          aria-label={name}
          className="time"
          value={draft ?? clock(value, true)}
          onChange={(k) => {
            setDraft(k.target.value);
          }}
          onBlur={done}
          onKeyDown={(k) => {
            if (k.key === 'Enter') done();
            if (k.key === 'Escape') setDraft(null);
          }}
        />
      </label>
      <Key
        aria-label={`${name}: one second later`}
        onClick={() => {
          set(value + 1);
        }}
      >
        +1 s
      </Key>
    </div>
  );
}

/** Looking at raw footage: choose a stretch and put it after the selected clip. */
export function AddRow({ v, e }: { v: FlightView; e: Edits }) {
  // Asked for, so the words follow another choice in the timeline.
  useEditor((s) => s.selected);
  const s = e.stretch;
  if (!s) return null;
  const near = v.moments.find((m) => m.seg === s.seg && m.t1 > s.from && m.t0 < s.to);
  const after = e.after();
  return (
    <div className="clip-row" role="group" aria-label="A new clip from the raw footage">
      <p className="clip-what">
        {near && <strong>{near.title}</strong>}
        <span className="quiet time">
          {clock(s.from, true)} to {clock(s.to, true)}
        </span>
        <span className="quiet">Goes after “{e.name(after)}”</span>
      </p>
      <Key
        title="Start here (I)"
        aria-keyshortcuts="I"
        onClick={() => {
          e.here('in');
        }}
      >
        Start here
      </Key>
      <Key
        title="End here (O)"
        aria-keyshortcuts="O"
        onClick={() => {
          e.here('out');
        }}
      >
        End here
      </Key>
      <Key
        icon="plus"
        look="main"
        onClick={() => {
          e.add(after);
        }}
      >
        Add this clip
      </Key>
    </div>
  );
}
