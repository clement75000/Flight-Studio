import { useEffect, useRef } from 'react';
import type { Moment } from '@flight-studio/core';
import { clock } from '../shared/format';
import { KIND, kindsOf } from './log';
import { Icon } from '../shared/Icon';

export type Kind = Moment['kind'] | 'all';

/** What happened in a take. Choosing a moment plays it. */
export function Moments({
  all,
  shown,
  now,
  kind,
  setKind,
  play,
}: {
  all: readonly Moment[];
  shown: readonly Moment[];
  now: Moment | undefined;
  kind: Kind;
  setKind: (kind: Kind) => void;
  play: (m: Moment) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const kinds = kindsOf(all);
  // The list keeps up with the picture, without moving the page.
  useEffect(() => {
    const at = list.current?.querySelector<HTMLElement>('[aria-current=true]');
    if (!list.current || !at) return;
    const [box, row] = [list.current.getBoundingClientRect(), at.getBoundingClientRect()];
    if (row.top < box.top) list.current.scrollTop -= box.top - row.top;
    else if (row.bottom > box.bottom) list.current.scrollTop += row.bottom - box.bottom;
  }, [now?.id]);
  return (
    <section className="log-moments" aria-label="Moments">
      <div className="panel-head">
        <h2>
          <Icon name="flag" />
          Moments
        </h2>
        {kinds.length > 1 && (
          <select
            aria-label="Which moments to show"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
            }}
          >
            <option value="all">Everything ({all.length})</option>
            {kinds.map((k) => (
              <option key={k.kind} value={k.kind}>
                {KIND[k.kind]} ({k.count})
              </option>
            ))}
          </select>
        )}
      </div>
      {all.length === 0 && (
        <p className="quiet">
          This footage came without flight data. Claude will work from its pictures.
        </p>
      )}
      <ol className="moments" ref={list}>
        {shown.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              aria-current={m === now}
              onClick={() => {
                play(m);
              }}
            >
              <span className="time">{clock(m.t0)}</span>
              {m.kind === 'speech' ? (
                <span>“{m.title}”</span>
              ) : (
                <span>
                  <strong>{m.title}</strong>
                  {m.detail && <span className="quiet"> {m.detail}</span>}
                  {m.must && <span className="tag">Kept whole</span>}
                </span>
              )}
              {m.kind === 'problem' && (
                <span className="sign" role="img" aria-label="Problem">
                  !
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
