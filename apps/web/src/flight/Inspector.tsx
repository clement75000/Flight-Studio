import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  isDrawn,
  letGo,
  patchClip,
  PHASES,
  type Bookend,
  type Clip,
  type Cut,
  type FlightView,
  type Frame,
  type Problem,
} from '@flight-studio/core';
import { call, flightUrl, keys, queries } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { ChartOn } from './ChartsPage';
import type { Edits } from './edits';
import { Ends } from './Ends';
import { useEditor } from './editor';
import { nameIn } from './names';
import type { Player } from './player';

/** Everything about the selected clip but its edges, which are in the row under the picture. */
export function Inspector({
  v,
  cut,
  problems,
  leftOut,
  p,
  say,
  move,
  remove,
}: {
  v: FlightView;
  cut: Cut;
  problems: readonly Problem[];
  /** The film has no shot of the selected clip. */
  leftOut: boolean;
  p: Player;
} & Pick<Edits, 'move' | 'remove' | 'say'>) {
  const { selected, edit } = useEditor();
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
        <Ends v={v} cut={cut} end={name} p={p} />
        <UsePicture id={v.id} p={p} say={say} />
      </Panel>
    );
  }
  const set = (patch: { [K in keyof Clip]?: Clip[K] | undefined }) => {
    edit((c) => patchClip(c, clip.id, patch as Partial<Clip>));
  };
  const at = cut.clips.indexOf(clip);
  // Only taxi may be played faster. A clip that is anyway can be put right here.
  const speeds =
    /taxi/i.test(cut.clips.slice(0, at + 1).findLast((c) => c.phase)?.phase ?? '') ||
    (clip.speed ?? 1) > 1;
  return (
    <Panel title={nameIn(v, cut, clip.id)} className="inspector">
      {clip.why && <p>{clip.why}</p>}
      {leftOut && (
        <p>
          The film leaves this clip out: the camera changes before any shot in it has lasted a
          second. Make it longer, or remove it.
        </p>
      )}
      {notes}
      <ChartOn v={v} clip={clip.id} />
      <div className="pair">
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
      </div>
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
        {speeds && (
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
      {!leftOut && <UsePicture id={v.id} p={p} say={say} />}
      <div className="inspector-keys">
        <Key
          aria-label="Move earlier"
          title="Move earlier (Alt + ←)"
          disabled={at === 0}
          onClick={() => {
            move(-1, clip.id);
          }}
        >
          ← Move
        </Key>
        <Key
          aria-label="Move later"
          title="Move later (Alt + →)"
          disabled={at === cut.clips.length - 1}
          onClick={() => {
            move(1, clip.id);
          }}
        >
          Move →
        </Key>
        <Key
          icon="trash"
          title="Remove (Delete)"
          onClick={() => {
            remove(clip.id);
          }}
        >
          Remove
        </Key>
      </div>
    </Panel>
  );
}

/** The frame on the picture stands for the flight from now on. */
function UsePicture({ id, p, say }: { id: string; p: Player; say: Edits['say'] }) {
  const use = useMutation({
    mutationFn: (cover: Frame) => call('PATCH', flightUrl(id), { cover }),
    onSuccess: async () => {
      say('This picture now stands for the flight on the Flights page.');
      await queries.invalidateQueries({ queryKey: keys.flights });
    },
  });
  return (
    <>
      <Key
        icon="film"
        disabled={use.isPending}
        onClick={() => {
          p.pause();
          use.mutate({ seg: p.take.seg, at: p.take.at });
        }}
      >
        Use this picture on Flights
      </Key>
      {use.error && <Trouble>{errorText(use.error)}</Trouble>}
    </>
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
