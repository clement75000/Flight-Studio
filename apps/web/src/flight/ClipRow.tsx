import { useState } from 'react';
import {
  clipSeconds,
  insertAfter,
  nextId,
  trim,
  type Clip,
  type Cut,
  type FlightView,
  type Problem,
} from '@flight-studio/core';
import { clock, readClock } from '../shared/format';
import { Key } from '../shared/ui';
import { useEditor } from './editor';
import { clipName } from './names';
import type { Player } from './player';

/** Under the picture: the selected clip and its edges, the edits made most. The rest opens beside it. */
export function ClipRow({
  v,
  cut,
  p,
  problems,
  more,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  problems: readonly Problem[];
  more: boolean;
}) {
  const { selected, edit, setMore } = useEditor();
  const clip = cut.clips.find((c) => c.id === selected);
  const name = selected === 'outro' ? 'outro' : 'intro';
  const c = clip ?? cut[name];
  const length = v.takes.find((t) => t.seg === c.seg)?.seconds ?? Infinity;
  const wrong = problems.some((x) => x.clip === (clip?.id ?? null));
  const set = (edge: 'in' | 'out', to: number) => {
    if (clip) {
      edit((x) => trim(x, clip.id, edge, to, length));
      p.show({ kind: 'film', at: p.placed.find((x) => x.id === clip.id)?.from ?? 0 });
      return;
    }
    const at =
      edge === 'in'
        ? Math.max(0, Math.min(to, c.out - 1))
        : Math.min(length, Math.max(to, c.in + 1));
    edit((x) => ({ ...x, [name]: { ...x[name], [edge]: at } }));
  };
  return (
    <div className="clip-row" role="group" aria-label="The selected clip">
      <p className="clip-what">
        {wrong && (
          <span className="sign" role="img" aria-label="Has a problem">
            !
          </span>
        )}
        {/* What opens beside the picture has the name on top. */}
        {!more && (
          <strong>{clip ? clipName(v, clip) : name === 'intro' ? 'Opening' : 'Ending'}</strong>
        )}
        <span className="quiet time">
          {more && 'Lasts '}
          {clock(clipSeconds(c), true)}
        </span>
      </p>
      <Edge
        key={`in ${selected}`}
        name="Starts at"
        value={c.in}
        set={(to) => {
          set('in', to);
        }}
      />
      <Edge
        key={`out ${selected}`}
        name="Ends at"
        value={c.out}
        set={(to) => {
          set('out', to);
        }}
      />
      <Key
        aria-expanded={more}
        aria-controls="clip-more"
        onClick={() => {
          setMore(!more);
        }}
      >
        Edit clip
      </Key>
    </div>
  );
}

function Edge({ name, value, set }: { name: string; value: number; set: (at: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    const t = draft === null ? null : readClock(draft);
    if (t !== null) set(t);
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
        <span className="quiet">{name.replace(' at', '')}</span>
        <input
          aria-label={name}
          className="time"
          value={draft ?? clock(value, true)}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done();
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
export function AddRow({
  v,
  p,
  at,
}: {
  v: FlightView;
  p: Player;
  at: { seg: string; at: number };
}) {
  const { edit, select, selected } = useEditor();
  const [from, setFrom] = useState(at.at);
  const [to, setTo] = useState<number | null>(null);
  const length = v.takes.find((t) => t.seg === at.seg)?.seconds ?? 0;
  const end = to !== null && to > from + 1 ? to : Math.min(length, from + 8);
  const near = v.moments.find((m) => m.seg === at.seg && m.t1 > at.at - 3 && m.t0 < at.at + 3);
  const add = () => {
    let id = '';
    edit((c) => {
      id = nextId(c);
      const clip: Clip = {
        id,
        seg: at.seg,
        in: Math.round(from * 10) / 10,
        out: Math.round(end * 10) / 10,
      };
      const last = c.clips.at(-1)?.id ?? null;
      return insertAfter(
        c,
        clip,
        selected === 'intro' ? null : selected === 'outro' ? last : selected,
      );
    });
    select(id);
    p.show({ kind: 'film', at: 0 });
  };
  return (
    <div className="clip-row" role="group" aria-label="A new clip from the raw footage">
      <p className="clip-what">
        <strong>{near ? near.title : 'Raw footage'}</strong>
        <span className="quiet time">
          {clock(from, true)} to {clock(end, true)}
        </span>
      </p>
      <Key
        onClick={() => {
          setFrom(at.at);
        }}
      >
        Start here
      </Key>
      <Key
        onClick={() => {
          setTo(at.at);
        }}
      >
        End here
      </Key>
      <Key look="main" disabled={end - from < 1} onClick={add}>
        Add this clip
      </Key>
    </div>
  );
}
