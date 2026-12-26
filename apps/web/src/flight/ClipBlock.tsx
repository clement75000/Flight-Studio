import { memo, useRef, useState, type PointerEvent } from 'react';
import { takeTime, THUMB, type FlightView, type Placed } from '@flight-studio/core';
import { media } from '../shared/api';
import { clock } from '../shared/format';
import { Profile } from '../shared/Profile';
import type { EdgeName } from './ruler';

const TILE = { w: 85, h: 48 };
/** Narrower than this, a name is only a letter or two; the handles then go beside the clip, not over it. */
const NARROW = 56;
/** How far a press moves before it is a drag. */
const DRAG = 8;

/** What a clip in the timeline can ask for. The same object for as long as the timeline is there. */
export interface ClipActions {
  readonly choose: (id: string) => void;
  /** Where an edge ends up when it is dragged to `to`; shows that moment. */
  readonly reach: (id: string, edge: EdgeName, to: number) => number;
  readonly trim: (id: string, edge: EdgeName, to: number) => void;
  /** The clip is held over this place of the window. */
  readonly carry: (id: string, x: number) => void;
  /** It is let go there, or not (null). */
  readonly drop: (id: string, x: number | null) => void;
  readonly rest: () => void;
}

/** One clip: its name, its pictures, its sound and the altitude flown. Drawn again only when it changes. */
export const ClipBlock = memo(function ClipBlock({
  v,
  c,
  name,
  pps,
  top,
  selected,
  pencil,
  watching,
  problem,
  carried,
  on,
}: {
  v: FlightView;
  c: Placed;
  name: string;
  pps: number;
  top: number;
  selected: boolean;
  pencil: boolean;
  watching: boolean;
  problem: boolean;
  carried: boolean;
  on: ClipActions;
}) {
  const [drag, setDrag] = useState<{ edge: EdgeName; x: number; to: number } | null>(null);
  const press = useRef<{ x: number; moved: boolean } | null>(null);
  const take = v.takes.find((t) => t.seg === c.clip.seg);
  const w = (c.to - c.from) * pps;
  const speed = typeof c.clip['speed'] === 'number' ? c.clip['speed'] : 1;
  const points = v.profile.filter((x) => x.seg === c.clip.seg);
  const locked = v.best.find(
    (b) => b.seg === c.clip.seg && b.t0 >= c.clip.in - 1 && b.t1 <= c.clip.out + 1,
  );
  const free = selected && !watching && c.id !== 'intro' && c.id !== 'outro';
  const every = take?.thumbs?.every ?? 1;
  const tiles = take?.thumbs
    ? Array.from({ length: Math.min(80, Math.ceil(w / TILE.w)) }, (_, i) =>
        Math.min(
          (take.thumbs?.count ?? 1) - 1,
          Math.floor(takeTime(c, c.from + ((i + 0.5) * TILE.w) / pps) / every),
        ),
      )
    : [];
  const handle = (edge: EdgeName) => ({
    className: `grip ${edge}`,
    'aria-hidden': true,
    onPointerDown: (e: PointerEvent) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ edge, x: e.clientX, to: c.clip[edge] });
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag)
        setDrag({
          ...drag,
          to: on.reach(c.id, edge, c.clip[edge] + ((e.clientX - drag.x) / pps) * speed),
        });
    },
    onPointerUp: () => {
      if (drag && drag.to !== c.clip[edge]) on.trim(c.id, edge, drag.to);
      else on.rest();
      setDrag(null);
    },
    onPointerCancel: () => {
      on.rest();
      setDrag(null);
    },
  });
  const by = drag ? ((drag.to - c.clip[drag.edge]) / speed) * pps : 0;
  const lasts = drag
    ? (drag.edge === 'in' ? c.clip.out - drag.to : drag.to - c.clip.in) / speed
    : 0;
  return (
    <li
      className={`clip ${c.parts.length ? '' : 'left-out'} ${selected ? 'selected' : ''} ${pencil ? 'pencil' : ''} ${w < NARROW ? 'slim' : ''} ${carried ? 'carried' : ''}`}
      style={{ width: w }}
    >
      <button
        type="button"
        className={free ? 'free' : ''}
        aria-pressed={selected}
        // One stop for Tab: the arrow keys go from clip to clip.
        tabIndex={selected ? 0 : -1}
        title={name}
        onClick={() => {
          if (!press.current?.moved) on.choose(c.id);
          press.current = null;
        }}
        onPointerDown={(e) => {
          press.current = { x: e.clientX, moved: false };
          if (free) e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const from = press.current;
          if (!free || !from || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          if (Math.abs(e.clientX - from.x) > DRAG) from.moved = true;
          if (from.moved) on.carry(c.id, e.clientX);
        }}
        onPointerUp={(e) => {
          if (press.current?.moved) on.drop(c.id, e.clientX);
        }}
        onPointerCancel={() => {
          press.current = null;
          on.drop(c.id, null);
        }}
        aria-label={`${name}, ${clock(c.from)} to ${clock(c.to)}${locked ? ', holds a shot you set up' : ''}${c.parts.length ? '' : ', left out of the film'}${problem ? ', has a problem' : ''}${pencil ? (watching ? ', changed by Claude' : ', Claude proposes a change') : ''}`}
      >
        <span className="clip-name">
          {problem && <b className="sign">!</b>}
          {locked && <Lock />}
          <span>{name}</span>
        </span>
        <span className="thumbs">
          {tiles.map((n, i) => (
            <i
              key={i}
              style={{
                width: TILE.w,
                height: TILE.h,
                backgroundImage: `url("${media(v.id, `studio/takes/${c.clip.seg}.thumbs.jpg`)}")`,
                backgroundSize: `${THUMB.columns * TILE.w}px auto`,
                backgroundPosition: `-${(n % THUMB.columns) * TILE.w}px -${Math.floor(n / THUMB.columns) * TILE.h}px`,
              }}
            />
          ))}
        </span>
        <span className="waves">
          {c.parts.map((x) => (
            <span
              key={x.in}
              className="wave"
              style={{
                width: (x.to - x.from) * pps,
                backgroundImage: `url("${media(v.id, `studio/takes/${c.clip.seg}.wave.png`)}")`,
                backgroundSize: `${((take?.seconds ?? 0) / speed) * pps}px 100%`,
                backgroundPosition: `-${(x.in / speed) * pps}px 0`,
              }}
            />
          ))}
        </span>
        <Profile points={points} from={c.clip.in} to={c.clip.out} top={top} />
      </button>
      {free && (
        <>
          <span {...handle('in')} />
          <span {...handle('out')} />
          {drag && (
            <span className="ghost" style={drag.edge === 'in' ? { left: by } : { right: -by }}>
              <b className="time">{clock(lasts, true)}</b>
            </span>
          )}
        </>
      )}
    </li>
  );
});
const Lock = () => (
  <svg className="lock" viewBox="0 0 12 14" width="10" height="12" aria-hidden="true">
    <path
      d="M2 6h8v7H2zM4 6V4a2 2 0 0 1 4 0v2"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    />
  </svg>
);
