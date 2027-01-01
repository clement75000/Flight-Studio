import { useState } from 'react';
import { WHOLE, windowOf, type Box, type FlightView, type ShortClip } from '@flight-studio/core';
import { Key } from '../shared/ui';
import { Still } from './Framed';
import { Seconds } from './Place';
import { TextField } from './TextField';

/** The least a frame holds: a smaller one is a slip of the hand. */
const LEAST = 40;

/** The chosen shot of a Short: what of the picture it shows, its words and its time. */
export function Shot({
  v,
  c,
  n,
  at,
  app,
  set,
  remove,
}: {
  v: FlightView;
  c: ShortClip;
  n: number;
  /** The moment in the picture. */
  at: number;
  app: boolean;
  set: (to: Partial<ShortClip>) => void;
  remove?: () => void;
}) {
  const full = c.layout === 'full';
  return (
    <div className="shot" role="group" aria-label={`Shot ${n}`}>
      {full && (
        <Frame
          id={v.id}
          seg={c.seg}
          at={at}
          n={n}
          box={c.box}
          set={(box) => {
            set({ box });
          }}
        />
      )}
      {(app || !full) && (
        <label className="field">
          <span>What it shows</span>
          <select
            value={c.layout}
            onChange={(e) => {
              set({ layout: e.target.value === 'split' ? 'split' : 'full' });
            }}
          >
            <option value="full">The game, on the whole screen</option>
            <option value="split">The game, with the app below it</option>
          </select>
        </label>
      )}
      <div className="shot-words">
        {full && (
          <TextField
            label="Title on the picture"
            value={c.title}
            max={200}
            set={(title) => {
              set({ title });
            }}
          />
        )}
        <TextField
          label={full && c.title ? 'Line under the title' : 'Small line above the caption'}
          value={c.sub}
          max={200}
          set={(sub) => {
            set({ sub });
          }}
        />
      </div>
      <TextField
        label="Caption"
        value={c.text}
        max={200}
        set={(text) => {
          set({ text });
        }}
      />
      <div className="script-place shot-place">
        <Seconds
          label="Starts at, in seconds"
          value={c.in}
          max={Math.max(0, c.out - 1)}
          set={(s) => {
            set({ in: s ?? 0 });
          }}
        />
        <Seconds
          label="Ends at, in seconds"
          value={c.out}
          max={v.takes.find((t) => t.seg === c.seg)?.seconds ?? c.out}
          set={(s) => {
            if (s !== null) set({ out: s });
          }}
        />
        {remove && (
          <Key icon="trash" look="quiet" aria-label={`Leave out shot ${n}`} onClick={remove}>
            Leave out
          </Key>
        )}
      </div>
    </div>
  );
}

/** The whole picture, with what the Short shows of it. The edges of the aircraft can be moved. */
function Frame({
  id,
  seg,
  at,
  n,
  box,
  set,
}: {
  id: string;
  seg: string;
  at: number;
  n: number;
  box: Box | null;
  set: (box: Box | null) => void;
}) {
  const [moved, setMoved] = useState<Box | null>(null);
  const now = moved ?? box ?? WHOLE;
  const { x, w } = windowOf(now);
  const keep = () => {
    if (moved) set(moved);
    setMoved(null);
  };
  const edge = (side: 'left' | 'right', name: string) => (
    <label className="field">
      <span>{name}</span>
      <input
        type="range"
        min={0}
        max={1920}
        step={10}
        value={now[side]}
        aria-label={`${name}, shot ${n}`}
        aria-valuetext={`${Math.round((now[side] / 1920) * 100)}% from the left`}
        onChange={(e) => {
          const to = Number(e.target.value);
          setMoved({
            ...now,
            [side]:
              side === 'left' ? Math.min(to, now.right - LEAST) : Math.max(to, now.left + LEAST),
          });
        }}
        onPointerUp={keep}
        onKeyUp={keep}
        onBlur={keep}
      />
    </label>
  );
  return (
    <div className="shot-frame">
      <div className="shot-whole">
        <div className="frame-pick" aria-hidden="true">
          <Still id={id} seg={seg} at={at} />
          <i style={{ insetInlineStart: `${(x / 1920) * 100}%`, width: `${(w / 1920) * 100}%` }} />
        </div>
        {box && (
          <Key
            look="quiet"
            className="flush"
            onClick={() => {
              set(null);
            }}
          >
            Show the whole picture
          </Key>
        )}
      </div>
      <div className="shot-edges">
        {edge('left', 'Left end of the aircraft')}
        {edge('right', 'Right end of the aircraft')}
      </div>
    </div>
  );
}
