import { useState } from 'react';
import type { FlightView } from '@flight-studio/core';
import { nameIn } from './names';

/** Where something plays: with which clip, and how far into it. */
export function Place({
  v,
  clip,
  after,
  set,
}: {
  v: FlightView;
  clip: string;
  after: number;
  set: (to: { clip?: string; after?: number }) => void;
}) {
  const { cut } = v;
  if (!cut) return null;
  const clips = ['intro', ...cut.clips.map((c) => c.id), 'outro'];
  const gone = !clips.includes(clip);
  return (
    <>
      <label className="field grow">
        <span>With the clip</span>
        <select
          value={gone ? '' : clip}
          onChange={(e) => {
            set({ clip: e.target.value });
          }}
        >
          {gone && <option value="">Choose a clip</option>}
          {clips.map((c) => (
            <option key={c} value={c}>
              {nameIn(v, cut, c)}
            </option>
          ))}
        </select>
      </label>
      <Seconds
        label="Seconds into it"
        value={after}
        max={600}
        set={(s) => {
          set({ after: s ?? 0 });
        }}
      />
    </>
  );
}

/** A number of seconds, kept when the field is left. Null is an empty field, where that means something. */
export function Seconds({
  label,
  value,
  max,
  empty,
  set,
}: {
  label: string;
  value: number | null;
  max: number;
  /** What an empty field means. */
  empty?: string;
  set: (s: number | null) => void;
}) {
  const shown = value === null ? '' : String(value);
  const [text, setText] = useState(shown);
  const [was, setWas] = useState(shown);
  if (was !== shown) {
    setWas(shown);
    setText(shown);
  }
  const keep = () => {
    const s = text.trim() === '' && empty !== undefined ? null : Number(text.replace(',', '.'));
    const good = s === null || (text.trim() !== '' && Number.isFinite(s) && s >= 0 && s <= max);
    if (!good) setText(shown);
    else if (s !== value) set(s === 0 && empty !== undefined ? null : s);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        placeholder={empty}
        onChange={(e) => {
          setText(e.target.value);
        }}
        onBlur={keep}
      />
    </label>
  );
}
