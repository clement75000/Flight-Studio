import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Cut, type FlightView, type Problem } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Key } from '../shared/ui';
import { ClipBlock, type ClipActions } from './ClipBlock';
import { useEditor } from './editor';
import type { Edits } from './edits';
import { useSize } from './Frames';
import { useHeights } from './heights';
import { nameIn } from './names';
import type { Player } from './player';
import type { Side } from './review';
import { clipOf, dropAt, keepInSight, moveEdge, moves, times } from './ruler';
import { Shortcuts } from './Shortcuts';
import { useTimelineShown } from './timeline-shown';
import { WholeFlight } from './WholeFlight';

const CLOSEST = 16;

interface Shown {
  v: FlightView;
  cut: Cut;
  p: Player;
  e: Edits;
  problems: readonly Problem[];
  /** The clips Claude's changes touch. */
  changed: ReadonlySet<string>;
}

/** The film, or everything that was filmed: footage under the altitude of the flight, and the keys for it. */
export function Timeline({
  sides,
  help,
  setHelp,
  ...film
}: Shown & {
  /** The film as it is, and with Claude's changes. Null when there is only one. */
  sides: { side: Side; change: (to: Side) => void } | null;
  help: boolean;
  setHelp: (open: boolean) => void;
}) {
  const save = useEditor((s) => s.save);
  const { shown, show } = useTimelineShown();
  const { v, cut, p, e } = film;
  const [zoom, setZoom] = useState(1);
  const [asked, setAsked] = useState(false);
  const raw = p.where.kind === 'raw';
  const whole = asked || raw;
  return (
    <section className={`timeline ${whole ? 'whole' : ''}`} aria-label="Timeline">
      <h2 className="only-spoken">{whole ? 'The whole flight' : 'The film'}</h2>
      <div className="timeline-keys">
        {/* Raw footage may be on the picture while it is hidden: this is the way back to the film. */}
        {(shown || raw) && (
          <div className="tabs sides" role="group" aria-label="What the timeline shows">
            <button
              type="button"
              aria-pressed={!whole}
              onClick={() => {
                setAsked(false);
                if (raw) e.back();
              }}
            >
              The film
            </button>
            <button
              type="button"
              aria-pressed={whole}
              onClick={() => {
                setAsked(true);
              }}
            >
              Whole flight
            </button>
          </div>
        )}
        {sides && (
          <div className="tabs sides" role="group" aria-label="Which film plays">
            <button
              type="button"
              aria-pressed={sides.side === 'before'}
              onClick={() => {
                sides.change('before');
              }}
            >
              Before
            </button>
            <button
              type="button"
              className="yellow"
              aria-pressed={sides.side === 'after'}
              onClick={() => {
                sides.change('after');
              }}
            >
              After
            </button>
          </div>
        )}
        <p className="quiet timeline-hint">
          {shown && whole && 'Bright parts are in the film. Slide to look at the rest.'}
        </p>
        <span className="quiet saved" role="status">
          {save === 'saved'
            ? 'Saved'
            : save === 'saving' || save === 'waiting'
              ? 'Saving'
              : 'Not saved'}
        </span>
        {shown && (
          <>
            <Key
              icon="zoomOut"
              className="edit"
              disabled={whole || zoom === 1}
              onClick={() => {
                setZoom(zoom / 2);
              }}
            >
              Zoom out
            </Key>
            <Key
              icon="zoomIn"
              className="edit"
              disabled={whole || zoom >= CLOSEST}
              onClick={() => {
                setZoom(zoom * 2);
              }}
            >
              Zoom in
            </Key>
          </>
        )}
        <Shortcuts open={help} set={setHelp} />
        <Key
          icon={shown ? 'fold' : 'unfold'}
          onClick={() => {
            show(!shown);
          }}
        >
          {shown ? 'Hide timeline' : 'Show timeline'}
        </Key>
      </div>
      {shown && whole && (
        <WholeFlight
          v={v}
          cut={cut}
          p={p}
          // From here on it shows raw footage. Once that is left, the film is back.
          found={() => {
            setAsked(false);
          }}
        />
      )}
      {shown && !whole && <Film {...film} zoom={zoom} />}
    </section>
  );
}

/** The clips one after another, each as high as the aircraft was, under the time of the film. */
function Film({ v, cut, p, e, problems, changed, zoom }: Shown & { zoom: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  /** The pointer is on the ruler: what is under it must not move away. */
  const held = useRef(false);
  const [width, setWidth] = useState(900);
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
  const [list, { h: high }] = useSize<HTMLOListElement>();
  const total = p.seconds;
  const pps = (Math.max(200, width - 1) / Math.max(1, total)) * zoom;
  const heights = useHeights(v);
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
        <ol ref={list} aria-label="Clips">
          {p.placed.map((c, i) => (
            <ClipBlock
              key={c.id}
              v={v}
              c={c}
              name={names[i] ?? ''}
              pps={pps}
              high={high}
              heights={heights}
              sound={zoom > 1}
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
