import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  takeTime,
  THUMB,
  trim,
  type Cut,
  type FlightView,
  type Placed,
  type Problem,
} from '@flight-studio/core';
import { media } from '../shared/api';
import { clock } from '../shared/format';
import { Profile } from '../shared/Profile';
import { Key } from '../shared/ui';
import { useEditor } from './editor';
import { clipName } from './names';
import type { Player } from './player';

const TILE = { w: 85, h: 48 };

export function Timeline({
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
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [zoom, setZoom] = useState(1);
  const { selected, select, show } = useEditor();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => {
      if (e) setWidth(e.contentRect.width);
    });
    o.observe(el);
    return () => {
      o.disconnect();
    };
  }, []);
  const total = p.seconds;
  const pps = (Math.max(200, width - 4) / Math.max(1, total)) * zoom;
  const top = useMemo(() => Math.max(1, ...v.profile.map((x) => x.alt)), [v.profile]);
  const pencil = new Set((v.proposal?.ops ?? []).flatMap((o) => ('clip' in o ? [o.clip] : [])));
  return (
    <section className="timeline" aria-label="Timeline">
      <div className="timeline-head">
        <h2>The film</h2>
        <span className="quiet time">{clock(total)}</span>
        <span className="grow" />
        <Key
          aria-label="Show less of the film, larger"
          disabled={zoom >= 16}
          onClick={() => {
            setZoom(zoom * 2);
          }}
        >
          Zoom in
        </Key>
        <Key
          disabled={zoom === 1}
          onClick={() => {
            setZoom(1);
          }}
        >
          Fit
        </Key>
      </div>
      <div className="track" ref={box}>
        <div className="track-in" style={{ width: total * pps }}>
          <ol>
            {p.placed.map((c) => (
              <ClipBlock
                key={c.id}
                v={v}
                c={c}
                pps={pps}
                top={top}
                selected={selected === c.id}
                pencil={pencil.has(c.id)}
                problem={problems.some((x) => x.clip === c.id)}
                choose={() => {
                  select(c.id);
                  show('clip');
                  p.pause();
                  p.show({ kind: 'film', at: c.from });
                }}
              />
            ))}
          </ol>
          {p.where.kind === 'film' && (
            <span className="needle" style={{ left: p.where.at * pps }} />
          )}
        </div>
      </div>
      <input
        className="scrub"
        type="range"
        min={0}
        max={total}
        step={0.1}
        value={p.where.kind === 'film' ? p.where.at : 0}
        aria-label="Place in the film"
        aria-valuetext={clock(p.where.at)}
        onChange={(e) => {
          p.pause();
          p.show({ kind: 'film', at: Number(e.target.value) });
        }}
      />
      <WholeFlight v={v} cut={cut} p={p} top={top} />
    </section>
  );
}

function ClipBlock({
  v,
  c,
  pps,
  top,
  selected,
  pencil,
  problem,
  choose,
}: {
  v: FlightView;
  c: Placed;
  pps: number;
  top: number;
  selected: boolean;
  pencil: boolean;
  problem: boolean;
  choose: () => void;
}) {
  const [drag, setDrag] = useState<{ edge: 'in' | 'out'; x: number; by: number } | null>(null);
  const edit = useEditor((s) => s.edit);
  const take = v.takes.find((t) => t.seg === c.clip.seg);
  const w = (c.to - c.from) * pps;
  const speed = typeof c.clip['speed'] === 'number' ? c.clip['speed'] : 1;
  const points = v.profile.filter((x) => x.seg === c.clip.seg);
  const locked = v.best.find(
    (b) => b.seg === c.clip.seg && b.t0 >= c.clip.in - 1 && b.t1 <= c.clip.out + 1,
  );
  const end = c.id === 'intro' || c.id === 'outro';
  const name = end ? (c.id === 'intro' ? 'Opening' : 'Ending') : clipName(v, c.clip);
  const every = take?.thumbs?.every ?? 1;
  const tiles = take?.thumbs
    ? Array.from({ length: Math.min(80, Math.ceil(w / TILE.w)) }, (_, i) =>
        Math.min(
          (take.thumbs?.count ?? 1) - 1,
          Math.floor(takeTime(c, c.from + ((i + 0.5) * TILE.w) / pps) / every),
        ),
      )
    : [];
  const handle = (edge: 'in' | 'out') => ({
    className: `grip ${edge}`,
    'aria-hidden': true,
    onPointerDown: (e: PointerEvent) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ edge, x: e.clientX, by: 0 });
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag) setDrag({ ...drag, by: e.clientX - drag.x });
    },
    onPointerUp: () => {
      if (drag)
        edit((x) =>
          trim(x, c.id, drag.edge, c.clip[drag.edge] + (drag.by / pps) * speed, take?.seconds),
        );
      setDrag(null);
    },
    onPointerCancel: () => {
      setDrag(null);
    },
  });
  return (
    <li
      className={`clip ${c.parts.length ? '' : 'left-out'} ${selected ? 'selected' : ''} ${pencil ? 'pencil' : ''}`}
      style={{ width: w }}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={choose}
        aria-label={`${name}, ${clock(c.from)} to ${clock(c.to)}${locked ? ', holds a shot you set up' : ''}${c.parts.length ? '' : ', left out of the film'}${problem ? ', has a problem' : ''}${pencil ? ', Claude proposes a change' : ''}`}
      >
        <span className="clip-name">
          {problem && <b className="sign">!</b>}
          {locked && <Lock />}
          {name}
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
      {selected && !end && (
        <>
          <span {...handle('in')} />
          <span {...handle('out')} />
          {drag && (
            <span
              className="ghost"
              style={drag.edge === 'in' ? { left: drag.by } : { right: -drag.by }}
            />
          )}
        </>
      )}
    </li>
  );
}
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

/** The whole flight under the film: what was kept is lit, what was left out is dim. Press to look at it. */
function WholeFlight({ v, cut, p, top }: { v: FlightView; cut: Cut; p: Player; top: number }) {
  const starts: Record<string, number> = {};
  let total = 0;
  for (const t of v.takes) {
    starts[t.seg] = total;
    total += t.seconds;
  }
  const x = (seg: string, at: number) => `${(((starts[seg] ?? 0) + at) / total) * 100}%`;
  const wide = (s: number) => `${(s / total) * 100}%`;
  const here = (starts[p.take.seg] ?? 0) + p.take.at;
  const find = (at: number) => {
    useEditor.getState().show('clip');
    const t = v.takes.findLast((k) => (starts[k.seg] ?? 0) <= at) ?? v.takes[0];
    if (t) {
      p.pause();
      p.show({ kind: 'raw', seg: t.seg, at: Math.min(t.seconds - 0.1, at - (starts[t.seg] ?? 0)) });
    }
  };
  return (
    <>
      <div className="timeline-head">
        <h2>The whole flight</h2>
        <span className="quiet">Lit parts are in the film. Slide to look at the rest.</span>
      </div>
      <div className="flight-strip whole">
        {[cut.intro, ...cut.clips, cut.outro]
          .filter((c) => c.seg in starts)
          .map((c, i) => (
            <span
              key={i}
              className="used"
              style={{ left: x(c.seg, c.in), width: wide(c.out - c.in) }}
            />
          ))}
        {v.takes.map((t) => (
          <span
            key={t.seg}
            className="one-take"
            style={{ left: x(t.seg, 0), width: wide(t.seconds) }}
          >
            <Profile
              points={v.profile.filter((k) => k.seg === t.seg)}
              from={0}
              to={t.seconds}
              top={top}
            />
          </span>
        ))}
        {v.phases
          .filter((k) => (k.t1 - k.t0) / total > 0.06)
          .map((k) => (
            <span key={`${k.seg}${k.phase}`} className="phase" style={{ left: x(k.seg, k.t0) }}>
              {k.phase}
            </span>
          ))}
        {v.moments
          .filter((m) => m.kind === 'mark' || m.must)
          .map((m) => (
            <span key={m.id} className="flag" style={{ left: x(m.seg, m.t0) }} title={m.title} />
          ))}
        <span className="needle" style={{ left: `${(here / total) * 100}%` }} />
        <input
          type="range"
          min={0}
          max={total}
          step={0.1}
          value={here}
          aria-label="Look through the whole flight"
          aria-valuetext={clock(here)}
          onChange={(e) => {
            find(Number(e.target.value));
          }}
        />
      </div>
    </>
  );
}
