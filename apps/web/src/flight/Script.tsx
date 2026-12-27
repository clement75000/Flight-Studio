import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  LINE_TEXT,
  type FlightView,
  type Line,
  type LineView,
  type Narration,
  type NarrationView,
} from '@flight-studio/core';
import { flightUrl, keys, media, post, queries } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { nameIn } from './names';
import type { Draft } from './draft';
import { Place } from './Place';

/** The lines a voice speaks, each with the clip it moves with. They are the user's to change. */
export function Script({
  v,
  n,
  edit,
}: {
  v: FlightView;
  n: NarrationView;
  edit: Draft<Narration>;
}) {
  const { change, error } = edit;
  const { lines } = edit.value;
  const set = (id: string, to: Partial<Line>) => {
    change({ lines: lines.map((l) => (l.id === id ? { ...l, ...to } : l)) });
  };
  const add = () => {
    const last = Math.max(0, ...lines.map((l) => Number(l.id.slice(1))));
    const clip = lines.at(-1)?.clip ?? v.cut?.clips[0]?.id ?? 'intro';
    change({ lines: [...lines, { id: `n${last + 1}`, clip, after: 0, text: '' }] });
  };
  return (
    <section className="stack" aria-labelledby="script">
      <h2 id="script">What the voice says</h2>
      {error && <Trouble>Your last change is not saved. {errorText(error)}</Trouble>}
      {n.offer && <Offer v={v} lines={n.offer} />}
      {lines.length === 0 && (
        <p className="quiet">Nothing yet. Ask Claude for a script, or write the first line.</p>
      )}
      <ol className="script" aria-label="Narration">
        {lines.map((l, i) => (
          <Row
            key={l.id}
            v={v}
            line={l}
            number={i + 1}
            on={n.lines.find((x) => x.id === l.id)}
            set={(to) => {
              set(l.id, to);
            }}
            remove={() => {
              change({ lines: lines.filter((x) => x.id !== l.id) });
            }}
          />
        ))}
      </ol>
      <Key icon="plus" onClick={add}>
        Add a line
      </Key>
    </section>
  );
}

function Row({
  v,
  line,
  number,
  on,
  set,
  remove,
}: {
  v: FlightView;
  line: Line;
  number: number;
  on: LineView | undefined;
  set: (to: Partial<Line>) => void;
  remove: () => void;
}) {
  const [text, setText] = useState(line.text);
  // Another script has lines of the same name. The row itself stays, or a press on it would be lost.
  const [was, setWas] = useState(line.text);
  if (was !== line.text) {
    setWas(line.text);
    setText(line.text);
  }
  return (
    <li className="panel">
      <label className="field">
        <span>
          Line {number}
          {on?.at !== null && on !== undefined && (
            <span className="quiet time">
              {' '}
              at {clock(on.at)}, {on.file ? '' : 'about '}
              {Math.max(1, Math.round(on.seconds))} s
            </span>
          )}
        </span>
        <textarea
          rows={2}
          maxLength={LINE_TEXT}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onBlur={() => {
            if (text.trim() !== line.text) set({ text: text.trim() });
          }}
        />
      </label>
      <div className="script-place">
        <Place v={v} clip={line.clip} after={line.after} set={set} />
      </div>
      {on?.at === null && (
        <Trouble>Its clip is no longer in the cut, so this line is not in the film.</Trouble>
      )}
      {on?.over && <Trouble>It goes on after the film ends. Shorten it, or start earlier.</Trouble>}
      {on?.late && !on.over && (
        <p className="quiet">It waits for the line before it, so it starts later than you asked.</p>
      )}
      <div className="row">
        {on?.file && (
          <audio
            controls
            preload="none"
            aria-label={`Listen to line ${number}`}
            src={media(v.id, on.file)}
          />
        )}
        {on && !on.file && line.text && <span className="quiet grow">No voice yet</span>}
        <Key icon="trash" look="quiet" aria-label={`Remove line ${number}`} onClick={remove}>
          Remove
        </Key>
      </div>
    </li>
  );
}

/** Another script by Claude. The user's stays until they take it. */
function Offer({ v, lines }: { v: FlightView; lines: readonly Line[] }) {
  const decide = useMutation({
    mutationFn: (accept: boolean) => post(`${flightUrl(v.id)}/narration/decide`, { accept }),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.narration(v.id) }),
  });
  return (
    <section className="script-offer stack" aria-label="Claude’s new script">
      <h3>Claude wrote another script</h3>
      <ol className="stack">
        {lines.map((l) => (
          <li key={l.id}>
            {v.cut && <span className="quiet">{nameIn(v, v.cut, l.clip)}: </span>}
            {l.text}
          </li>
        ))}
      </ol>
      <div className="row">
        <Key
          icon="check"
          look="pencil"
          disabled={decide.isPending}
          onClick={() => {
            decide.mutate(true);
          }}
        >
          Use this script
        </Key>
        <Key
          disabled={decide.isPending}
          onClick={() => {
            decide.mutate(false);
          }}
        >
          Keep mine
        </Key>
      </div>
      {decide.error && <Trouble>{errorText(decide.error)}</Trouble>}
    </section>
  );
}
