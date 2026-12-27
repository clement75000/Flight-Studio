import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatView } from '@flight-studio/core';
import { dollars } from '../shared/format';
import { Key } from '../shared/ui';
import { NAMES } from './names';
import { Answer, Items } from './Items';

const PAGE = 60;
const NEAR = 48;

/** One conversation. Hiding it changes nothing about the work. */
export function Talk({ flight, v }: { flight: string; v: ChatView }) {
  const name = NAMES[v.kind];
  return (
    <section className="talk" aria-label={v.title === name ? name : `${name}: ${v.title}`}>
      <header>
        <h3 className="grow">{v.title}</h3>
        <span className="quiet">
          {v.title !== name && `${name} `}
          {v.cost > 0 && <span className="time">{dollars(v.cost)}</span>}
        </span>
      </header>
      <Log flight={flight} v={v} />
    </section>
  );
}

function Log({ flight, v }: { flight: string; v: ChatView }) {
  const [most, setMost] = useState(PAGE);
  const box = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const { items, partial, on } = v;
  // The newest words stay in sight only for someone who is reading them.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && atEnd) el.scrollTop = el.scrollHeight;
  }, [items, partial, atEnd]);
  // A panel that gets smaller or larger keeps its end in sight too.
  useEffect(() => {
    const el = box.current;
    if (!el || !atEnd) return;
    const seen = new ResizeObserver(() => {
      el.scrollTop = el.scrollHeight;
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
    };
  }, [atEnd]);
  const early = Math.max(0, items.length - most);
  const shown = early ? items.slice(early) : items;
  const cut = !on && items.at(-1)?.t !== 'end';
  return (
    <div className="chat-reader">
      <div
        ref={box}
        className="chat-log"
        role="log"
        aria-live="off"
        aria-label="What was said"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR);
        }}
      >
        {early > 0 && (
          <Key
            onClick={() => {
              setAtEnd(false);
              setMost(most + PAGE);
            }}
          >
            Show earlier
          </Key>
        )}
        {early === 0 && v.left > 0 && (
          <p className="quiet">The beginning is kept in the flight’s folder, under studio/chats.</p>
        )}
        <Items flight={flight} chat={v.id} items={shown} on={on} />
        {partial && <Answer text={partial} going />}
        {cut && <p className="chat-end quiet">This ended before Claude answered.</p>}
      </div>
      {!atEnd && (
        <Key
          className="chat-newest"
          onClick={() => {
            setAtEnd(true);
          }}
        >
          Go to the newest
        </Key>
      )}
    </div>
  );
}
