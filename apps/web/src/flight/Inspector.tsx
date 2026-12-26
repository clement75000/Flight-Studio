import { useState } from 'react';
import {
  clipSeconds,
  isDrawn,
  letGo,
  moveBy,
  patchClip,
  PHASES,
  removeClip,
  trim,
  type Bookend,
  type Clip,
  type Cut,
  type FlightView,
  type Problem,
} from '@flight-studio/core';
import { clock, readClock } from '../shared/format';
import { Field, Key, Panel } from '../shared/ui';
import { useEditor } from './editor';
import { clipName } from './names';
import type { Player } from './player';

export function Inspector({
  v,
  cut,
  p,
  problems,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  problems: readonly Problem[];
}) {
  const { selected, edit, select } = useEditor();
  const clip = cut.clips.find((c) => c.id === selected);
  const name = selected === 'outro' ? 'outro' : 'intro';
  const mine = problems.filter((x) => (clip ? x.clip === clip.id : x.clip === null));
  const notes = mine.map((x) => (
    <div className="problem" key={x.text}>
      <p>{x.text}</p>
      {x.take && (
        <Key
          onClick={() => {
            edit((c) => letGo(c, x.take ?? ''));
          }}
        >
          Let this shot go
        </Key>
      )}
    </div>
  ));
  if (!clip) {
    const end = cut[name];
    const set = (patch: Partial<Bookend>) => {
      edit((c) => ({ ...c, [name]: { ...c[name], ...patch } }));
    };
    return (
      <Panel title={name === 'intro' ? 'Opening' : 'Ending'} className="inspector">
        {notes}
        <Text
          label={isDrawn(end) ? 'Name in the chapters' : 'Title'}
          value={end.title}
          save={(title) => {
            if (title) set({ title });
          }}
        />
        {isDrawn(end) ? (
          <p className="quiet">Its title is in the picture already, so none is added.</p>
        ) : (
          <Text
            label="Line under it"
            value={end.sub ?? ''}
            save={(sub) => {
              set({ sub });
            }}
          />
        )}
        <Edges
          key={name}
          c={end}
          length={v.takes.find((t) => t.seg === end.seg)?.seconds ?? Infinity}
          set={(edge, at, max) => {
            set(
              edge === 'in'
                ? { in: Math.max(0, Math.min(at, end.out - 1)) }
                : { out: Math.min(max, Math.max(at, end.in + 1)) },
            );
          }}
        />
      </Panel>
    );
  }
  const set = (patch: { [K in keyof Clip]?: Clip[K] | undefined }) => {
    edit((c) => patchClip(c, clip.id, patch as Partial<Clip>));
  };
  const at = cut.clips.indexOf(clip);
  const taxi = /taxi/i.test(cut.clips.slice(0, at + 1).findLast((c) => c.phase)?.phase ?? '');
  return (
    <Panel title={clipName(v, clip)} className="inspector">
      {clip.why && <p>{clip.why}</p>}
      {p.placed.find((x) => x.id === clip.id)?.parts.length === 0 && (
        <p>
          The film leaves this clip out: the camera changes before any shot in it has lasted a
          second. Make it longer, or remove it.
        </p>
      )}
      {notes}
      <Text
        label="Title"
        value={clip.title ?? ''}
        save={(t) => {
          set({ title: t || undefined });
        }}
      />
      <Text
        label="Caption"
        value={clip.sub ?? ''}
        save={(t) => {
          set({ sub: t || undefined });
        }}
      />
      <Edges
        key={clip.id}
        c={clip}
        length={v.takes.find((t) => t.seg === clip.seg)?.seconds ?? Infinity}
        set={(edge, to, max) => {
          edit((c) => trim(c, clip.id, edge, to, max));
          p.show({ kind: 'film', at: p.placed.find((x) => x.id === clip.id)?.from ?? 0 });
        }}
      />
      <div className="pair">
        <Field label="Phase starts here">
          <select
            value={clip.phase ?? ''}
            onChange={(e) => {
              set({ phase: e.target.value || undefined });
            }}
          >
            <option value="">Same as before</option>
            {[...new Set([...PHASES, ...(clip.phase ? [clip.phase] : [])])].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        {taxi && (
          <Field label="Speed">
            <select
              value={clip.speed ?? 1}
              onChange={(e) => {
                const s = Number(e.target.value);
                set({ speed: s > 1 ? s : undefined });
              }}
            >
              {[...new Set([1, 2, 4, 6, 8, clip.speed ?? 1])]
                .sort((a, b) => a - b)
                .map((x) => (
                  <option key={x} value={x}>
                    {x === 1 ? 'Real time' : `×${x}`}
                  </option>
                ))}
            </select>
          </Field>
        )}
        {v.takes.find((t) => t.seg === clip.seg)?.hasApp && (
          <Field label="Remote Cockpit">
            <select
              value={clip.pip ?? 'auto'}
              onChange={(e) => {
                set({
                  pip:
                    e.target.value === 'on' ? 'on' : e.target.value === 'off' ? 'off' : undefined,
                });
              }}
            >
              <option value="auto">Shown when used</option>
              <option value="on">Always shown</option>
              <option value="off">Hidden</option>
            </select>
          </Field>
        )}
      </div>
      <div className="row wrap">
        <Key
          disabled={at === 0}
          onClick={() => {
            edit((c) => moveBy(c, clip.id, -1));
          }}
        >
          Move earlier
        </Key>
        <Key
          disabled={at === cut.clips.length - 1}
          onClick={() => {
            edit((c) => moveBy(c, clip.id, 1));
          }}
        >
          Move later
        </Key>
        <span className="grow" />
        <Key
          look="quiet"
          onClick={() => {
            edit((c) => removeClip(c, clip.id));
            select(cut.clips[at + 1]?.id ?? cut.clips[at - 1]?.id ?? 'intro');
          }}
        >
          Remove
        </Key>
      </div>
    </Panel>
  );
}

/** One undo step per edit, not per letter. */
function Text({ label, value, save }: { label: string; value: string; save: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    if (draft !== null && draft.trim() !== value) save(draft.trim());
    setDraft(null);
  };
  return (
    <Field label={label}>
      <input
        value={draft ?? value}
        maxLength={120}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </Field>
  );
}

function Edges({
  c,
  length,
  set,
}: {
  c: { in: number; out: number; speed?: number | undefined };
  length: number;
  set: (edge: 'in' | 'out', at: number, max: number) => void;
}) {
  return (
    <div className="edges">
      {(['in', 'out'] as const).map((edge) => (
        <Edge
          key={edge}
          name={edge === 'in' ? 'Starts at' : 'Ends at'}
          value={c[edge]}
          set={(at) => {
            set(edge, at, length);
          }}
        />
      ))}
      <p className="quiet">
        Lasts <span className="time">{clock(clipSeconds(c), true)}</span>
      </p>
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
      <Field label={name}>
        <input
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
      </Field>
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
