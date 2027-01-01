import type { FlightView, Short, ShortView } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Framed } from './Framed';

/** The Shorts by name, with how far each is. Pressing one shows it beside the list. */
export function ShortList({
  v,
  list,
  views,
  chosen,
  changed,
  choose,
}: {
  v: FlightView;
  list: readonly Short[];
  views: readonly ShortView[];
  chosen: string;
  /** Those that Claude's changes are about. */
  changed: ReadonlySet<string>;
  choose: (id: string) => void;
}) {
  return (
    <ul className="pick-list short-list" aria-label="Shorts">
      {list.map((s) => {
        const view = views.find((x) => x.id === s.id);
        const [first] = s.clips;
        const pencil = changed.has(s.id);
        return (
          <li key={s.id} className={`pick ${pencil ? 'pencil' : ''}`}>
            <button
              type="button"
              aria-current={s.id === chosen}
              onClick={() => {
                choose(s.id);
              }}
            >
              {first && <Framed id={v.id} c={first} at={(first.in + first.out) / 2} plain />}
              <span className="pick-says">
                <strong>{s.name}</strong>
                <span className="quiet">
                  <span className="time">{clock(view?.seconds ?? 0)}</span>
                  {' · '}
                  {!view?.file ? 'Not made' : view.current ? 'Made' : 'Changed since made'}
                </span>
                {pencil && <span className="only-spoken">, changed by Claude</span>}
              </span>
              {view?.problems.length ? (
                <>
                  <span className="sign" aria-hidden="true">
                    !
                  </span>
                  <span className="only-spoken">, something to put right</span>
                </>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
