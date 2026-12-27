import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Cut, type FlightView, type Problem } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Key } from '../shared/ui';
import { ClipBlock, type ClipActions } from './ClipBlock';
import { useEditor } from './editor';
import type { Edits } from './edits';
import { nameIn } from './names';
import type { Player } from './player';
import { clipOf, dropAt, keepInSight, moveEdge, moves, times } from './ruler';
import { Shortcuts } from './Shortcuts';
import { WholeFlight } from './WholeFlight';

const CLOSEST = 16;

export function Timeline({
  v,
  cut,
  p,
  e,
  problems,
  changed,
  help,
  setHelp,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  e: Edits;
  problems: readonly Problem[];
  /** The clips Claude's changes touch. */
  changed: ReadonlySet<string>;
  help: boolean;
  setHelp: (open: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  /** The pointer is on the ruler: what is under it must not move away. */
  const held = useRef(false);
  const [width, setWidth] = useState(900);
  const [zoom, setZoom] = useState(1);
  const [drop, setDrop] = useState<{ id: string; after: string; at: number } | null>(null);
  const selected = useEditor((s) => s.selected);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([x]) => {
      if (x) setWidth(x.contentRect.width);
    });
    o.observe(el);
    return () => {
      o.disconnect();
    };
  }, []);
  const total = p.seconds;
  const pps = (Math.max(200, width - 1) / Math.max(1, total)) * zoom;
  const top = useMemo(() => Math.max(1, ...v.profile.map((x) => x.alt)), [v.profile]);
  const names = useMemo(() => p.placed.map((c) => nameIn(v, cut, c.id)), [v, cut, p.placed]);

  // What plays, and what is gone to, is in sight.
  const x = p.where.kind === 'film' ? p.where.at * pps : null;
  useEffect(() => {
    const el = box.current;
    if (!el || x === null || held.current) return;
    const left = keepInSight(x, el.scrollLeft, el.clientWidth);
    if (left !== el.scrollLeft) el.scrollLeft = left;
  }, [x]);
  // The keyboard goes along when it was on a clip.
  useEffect(() => {
    const now = inner.current?.querySelector<HTMLElement>('.clip.selected button');
    if (now && document.activeElement?.closest('.clip') && document.activeElement !== now)
      now.focus({ preventScroll: true });
  }, [selected]);

  // The clips are drawn again only when they change, so what they ask for is looked up when they ask.
  const live = useRef({ cut, p, e, pps });
  useEffect(() => {
    live.current = { cut, p, e, pps };
  });
  const landing = useCallback((id: string, clientX: number) => {
    const { p: now, cut: film, pps: scale } = live.current;
    const from = inner.current?.getBoundingClientRect().left ?? 0;
    const to = dropAt(now.placed, (clientX - from) / scale);
    return moves(film, id, to.after) ? { id, ...to } : null;
  }, []);
  const on = useMemo<ClipActions>(
    () => ({
      choose: (id) => {
        live.current.e.choose(id);
      },
      reach: (id, edge, to) => {
        const { cut: film, p: now } = live.current;
        const c = clipOf(film, id);
        if (!c) return to;
        const length = v.takes.find((t) => t.seg === c.seg)?.seconds;
        const at = clipOf(moveEdge(film, id, edge, to, length), id)?.[edge] ?? to;
        now.peek(c.seg, edge === 'in' ? at : at - 0.05);
        return at;
      },
      trim: (id, edge, to) => {
        live.current.e.edge(id, edge, to);
      },
      carry: (id, clientX) => {
        setDrop(landing(id, clientX) ?? { id, after: id, at: -1 });
      },
      drop: (id, clientX) => {
        const to = clientX === null ? null : landing(id, clientX);
        if (to) live.current.e.place(id, to.after);
        setDrop(null);
      },
      rest: () => {
        live.current.p.show(live.current.p.where);
      },
    }),
    [v.takes, landing],
  );
  return (
    <section className="timeline" aria-label="Timeline">
      <h2 className="only-spoken">The film</h2>
      <div className="track" ref={box}>
        <div className="track-in" ref={inner} style={{ width: total * pps }}>
          <div className="ruler">
            <Times total={total} pps={pps} />
            <input
              className="scrub"
              type="range"
              min={0}
              max={total}
              step={0.1}
              value={p.where.kind === 'film' ? p.where.at : 0}
              aria-label="Place in the film"
              aria-valuetext={clock(p.where.kind === 'film' ? p.where.at : 0)}
              onChange={(k) => {
                e.go(Number(k.target.value));
              }}
              onPointerDown={() => {
                held.current = true;
                const free = () => {
                  held.current = false;
                  window.removeEventListener('pointerup', free);
                  window.removeEventListener('pointercancel', free);
                };
                window.addEventListener('pointerup', free);
                window.addEventListener('pointercancel', free);
              }}
            />
          </div>
          <ol aria-label="Clips">
            {p.placed.map((c, i) => (
              <ClipBlock
                key={c.id}
                v={v}
                c={c}
                name={names[i] ?? ''}
                pps={pps}
                top={top}
                selected={selected === c.id}
                pencil={changed.has(c.id)}
                watching={e.locked}
                problem={problems.some((k) => k.clip === c.id)}
                carried={drop?.id === c.id}
                on={on}
              />
            ))}
          </ol>
          {x !== null && <span className="needle" style={{ left: x }} />}
          {drop && drop.at >= 0 && <span className="landing" style={{ left: drop.at * pps }} />}
        </div>
      </div>
      <div className="timeline-keys">
        <div className="timeline-head">
          <h2 className="small">The whole flight</h2>
          <span className="quiet">Lit parts are in the film. Slide for the rest.</span>
        </div>
        <Key
          icon="previous"
          title="Previous clip (↑)"
          aria-keyshortcuts="ArrowUp"
          onClick={() => {
            e.step(-1);
          }}
        >
          Previous clip
        </Key>
        <Key
          icon="next"
          title="Next clip (↓)"
          aria-keyshortcuts="ArrowDown"
          onClick={() => {
            e.step(1);
          }}
        >
          Next clip
        </Key>
        <Key
          icon="zoomOut"
          className="edit"
          disabled={zoom === 1}
          onClick={() => {
            setZoom(zoom / 2);
          }}
        >
          Zoom out
        </Key>
        <Key
          icon="zoomIn"
          className="edit"
          disabled={zoom >= CLOSEST}
          onClick={() => {
            setZoom(zoom * 2);
          }}
        >
          Zoom in
        </Key>
        <Shortcuts open={help} set={setHelp} />
      </div>
      <WholeFlight v={v} cut={cut} p={p} top={top} />
    </section>
  );
}

function Times({ total, pps }: { total: number; pps: number }) {
  const list = useMemo(() => times(total, pps), [total, pps]);
  return list.map((t) => (
    <span key={t} className="time" style={{ left: t * pps }} aria-hidden="true">
      {clock(t)}
    </span>
  ));
}
