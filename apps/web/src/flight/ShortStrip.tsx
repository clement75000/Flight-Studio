import type { Short } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Framed } from './Framed';
import { shotKey } from './review';

/** The shots of a Short beside each other. Pressing one shows it in the picture. Claude's changes are in yellow. */
export function ShortStrip({
  id,
  s,
  on,
  needs,
  changed,
  press,
}: {
  id: string;
  s: Short;
  /** The place of the chosen shot. */
  on: number;
  /** The places of those with something to put right. */
  needs: ReadonlySet<number | null>;
  changed: ReadonlySet<string> | undefined;
  press: (shot: string) => void;
}) {
  return (
    <ol className="short-strip" aria-label={`The shots of ${s.name}`}>
      {s.clips.map((c, i) => {
        const pencil = changed?.has(shotKey(s.id, c.id)) ?? false;
        return (
          <li key={c.id} className={pencil ? 'pencil' : ''}>
            <button
              type="button"
              aria-current={i === on}
              onClick={() => {
                press(c.id);
              }}
            >
              <Framed id={id} c={c} at={(c.in + c.out) / 2} plain />
              <span>
                <span className="only-spoken">Shot </span>
                {i + 1}
                <span className="only-spoken">
                  , {clock(c.in)} to {clock(c.out)}
                </span>
                {pencil && <span className="only-spoken">, changed by Claude</span>}
                {needs.has(i) && (
                  <>
                    <span className="sign" aria-hidden="true">
                      !
                    </span>
                    <span className="only-spoken">, something to put right</span>
                  </>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
