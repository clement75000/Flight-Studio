import { useState } from 'react';
import {
  isDrawn,
  letGo,
  moveBy,
  patchClip,
  PHASES,
  removeClip,
  type Bookend,
  type Clip,
  type Cut,
  type FlightView,
  type Problem,
} from '@flight-studio/core';
import { Field, Key, Panel } from '../shared/ui';
import { useEditor } from './editor';
import { clipName } from './names';

/** Everything about the selected clip but its edges, which are in the row under the picture. */
export function Inspector({
  v,
  cut,
  problems,
}: {
  v: FlightView;
  cut: Cut;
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
