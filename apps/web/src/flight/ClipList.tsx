import { memo, useEffect, useMemo, useRef } from 'react';
import type { Cut, FlightView, Placed, Problem } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Icon } from '../shared/Icon';
import { byPhase, pictured, scrollFor } from './clip-groups';
import { Frames } from './Frames';
import { nameIn } from './names';

/** A row's picture, in pixels. */
const SMALL = { w: 64, h: 36 };

/** Every clip by name, under its phase: in a long film most are too narrow in the timeline to be read or pressed.
    Drawn again only when the film changes, not for each frame that plays. */
export const ClipList = memo(function ClipList({
  v,
  cut,
  placed,
  problems,
  changed,
  selected,
  choose,
}: {
  v: FlightView;
  cut: Cut;
  placed: readonly Placed[];
  problems: readonly Problem[];
  /** The clips Claude's changes touch. */
  changed: ReadonlySet<string>;
  selected: string;
  choose: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => byPhase(placed), [placed]);
  // The chosen clip is in sight. Only the list itself moves: where the page scrolls, the picture must stay.
  useEffect(() => {
    const el = box.current;
    const row = el?.querySelector<HTMLElement>("button[aria-pressed='true']");
    if (!el || !row) return;
    if (el.contains(document.activeElement) && document.activeElement !== row)
      row.focus({ preventScroll: true });
    if (el.scrollHeight <= el.clientHeight) return;
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    const head = row.closest('section')?.querySelector('h3')?.offsetHeight ?? 0;
    el.scrollTop = scrollFor(
      { top, height: row.offsetHeight },
      { top: el.scrollTop, height: el.clientHeight },
      head,
    );
  }, [selected, placed]);
  return (
    <div className="clip-list" ref={box} role="group" aria-label="All clips">
      {groups.map((g) => (
        <section key={g.clips[0]?.id} aria-label={g.phase || undefined}>
          {g.phase && <h3>{g.phase}</h3>}
          <ol>
            {g.clips.map((c) => {
              const name = nameIn(v, cut, c.id);
              const wrong = problems.some((x) => x.clip === c.id);
              const pencil = changed.has(c.id);
              const at = pictured(c, v.takes);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`listed ${pencil ? 'pencil' : ''}`}
                    aria-pressed={selected === c.id}
                    // One stop for Tab, as in the timeline: the arrow keys go from clip to clip.
                    tabIndex={selected === c.id ? 0 : -1}
                    aria-label={`Go to ${name}, at ${clock(c.from)}, lasts ${clock(c.to - c.from)}${c.parts.length ? '' : ', left out of the film'}${wrong ? ', has a problem' : ''}${pencil ? ', in Claude’s changes' : ''}`}
                    onClick={() => {
                      choose(c.id);
                    }}
                  >
                    <span className="clip-thumb">
                      {at ? (
                        <Frames
                          flight={v.id}
                          {...SMALL}
                          at={() => ({ take: v.takes.find((t) => t.seg === at.seg), t: at.t })}
                        />
                      ) : (
                        <Icon name="film" />
                      )}
                    </span>
                    {wrong && <span className="sign">!</span>}
                    <span className="listed-name">{name}</span>
                    <span className="time">
                      {c.parts.length ? clock(c.to - c.from) : 'Left out'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
});
