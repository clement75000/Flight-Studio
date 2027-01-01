import { useState } from 'react';
import { WHOLE, windowOf, type Box, type FlightView, type ShortClip } from '@flight-studio/core';
import { Fold } from '../shared/Fold';
import { clock } from '../shared/format';
import { Key } from '../shared/ui';
import { Framed, Still } from './Framed';
import { Seconds } from './Place';
import { TextField } from './TextField';

/** The least a frame holds: a smaller one is a slip of the hand. */
const LEAST = 40;

/** One shot of a Short: what of the picture it shows, its words and its time. */
export function Shot({
  v,
  c,
  n,
  app,
  needs,
  set,
  remove,
}: {
  v: FlightView;
  c: ShortClip;
  n: number;
  app: boolean;
  /** Something about it is to be put right. */
  needs: boolean;
  set: (to: Partial<ShortClip>) => void;
  remove?: () => void;
}) {
  const [part, setPart] = useState(0.5);
  const at = c.in + (c.out - c.in) * part;
  const full = c.layout === 'full';
  return (
    <li>
      <Fold
        as="h4"
        title={`Shot ${n}`}
        says={[`${clock(c.in)} to ${clock(c.out)}`, c.title || c.text || c.sub]
          .filter(Boolean)
          .join(' · ')}
        needs={needs && 'Something to put right'}
      >
        <div className="shot-pictures">
          <Framed id={v.id} c={c} at={at} />
          <div className="stack">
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
            <label className="field">
              <span>Look through the shot</span>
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
          </div>
        </div>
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
        <TextField
          label="Caption"
          value={c.text}
          max={200}
          set={(text) => {
            set({ text });
          }}
        />
        <div className="script-place">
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
        </div>
        {remove && (
          <Key
            icon="trash"
            look="quiet"
            className="flush"
            aria-label={`Leave out shot ${n}`}
            onClick={remove}
          >
            Leave out
          </Key>
        )}
      </Fold>
    </li>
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
    <>
      <div className="frame-pick" aria-hidden="true">
        <Still id={id} seg={seg} at={at} />
        <i style={{ insetInlineStart: `${(x / 1920) * 100}%`, width: `${(w / 1920) * 100}%` }} />
      </div>
      {edge('left', 'Left end of the aircraft')}
      {edge('right', 'Right end of the aircraft')}
      {box && (
        <Key
          look="quiet"
          onClick={() => {
            set(null);
          }}
        >
          Show the whole picture
        </Key>
      )}
    </>
  );
}
