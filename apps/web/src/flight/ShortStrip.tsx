import { useEffect, useRef } from 'react';
import type { Short } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Framed } from './Framed';
import { reached, shotKey, type Goal } from './review';

/** The shots of a Short beside each other, with those that Claude's changes are about in yellow. */
export function ShortStrip({
  id,
  s,
  changed,
  goal,
}: {
  id: string;
  s: Short;
  changed: ReadonlySet<string>;
  /** The shot that is asked for, when it is one of these. */
  goal: Goal | null;
}) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!goal) return;
    const shot = box.current?.children[s.clips.findIndex((c) => c.id === goal.clip)];
    // Then the shot within its row, which may be longer than the page is wide.
    (shot ?? box.current)?.scrollIntoView({ block: 'center', inline: 'nearest' });
    reached();
  });
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls
    <ol className="short-strip" ref={box} tabIndex={0} aria-label={`The shots of ${s.name}`}>
      {s.clips.map((c, i) => {
        const pencil = changed.has(shotKey(s.id, c.id));
        return (
          <li key={c.id} className={pencil ? 'pencil' : ''}>
            <Framed id={id} c={c} at={(c.in + c.out) / 2} />
            <span>
              Shot {i + 1}
              {pencil && <span className="only-spoken">, changed by Claude</span>}
            </span>
            <span className="quiet time">
              {clock(c.in)} to {clock(c.out)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
