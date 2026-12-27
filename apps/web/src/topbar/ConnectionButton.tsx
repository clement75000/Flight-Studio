import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { post, useAppState } from '../shared/api';
import { useServerLink } from '../shared/server-link';
import { rowsOf, serverSign, sumUp, type Mark, type Row } from './connections';
import { Icon } from '../shared/Icon';

const SIGN: Record<Mark, string> = { ok: '✓', off: '–', bad: '!', unknown: '?' };
/** Long enough that a link which comes straight back is not spoken of. */
const SETTLED_MS = 2000;

/** The server's state, then what it is connected to: a sign and a word each in the bar, and the whole list when pressed. */
export function ConnectionButton() {
  const link = useServerLink((s) => s.state);
  const rows = rowsOf(link, useAppState().data);
  const { mark, word } = sumUp(link, rows);
  const server = serverSign(link);
  const linked = link === 'open';
  const name = `Connections: ${linked ? `server connected, ${word.toLowerCase()}` : word}`;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);

  return (
    <div
      className="connection"
      ref={box}
      onBlur={(e) => {
        // Tabbed out of it. A press outside is seen above.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="bar-key"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={name}
        title={name}
        onClick={() => {
          setOpen(!open);
          // Someone may have just signed in or installed something.
          if (!open) void post('/api/connections/check').catch(() => {});
        }}
      >
        <span className="badged">
          <Icon name="server" size={22} />
          <Sign mark={server.mark} />
        </span>
        <span className={linked ? 'word server-ok' : 'word'}>{server.word}</span>
        {/* Without the server nothing is known of the rest. */}
        {linked && (
          <>
            <span className="badged">
              <Icon name="plug" size={22} />
              <Sign mark={mark} />
            </span>
            <span className="word">{word}</span>
          </>
        )}
      </button>
      {open && (
        <List
          id={id}
          rows={rows}
          close={() => {
            setOpen(false);
          }}
        />
      )}
      <Spoken word={word} />
    </div>
  );
}

const Sign = ({ mark }: { mark: Mark }) => (
  <span className={`badge ${mark}`} aria-hidden="true">
    {SIGN[mark]}
  </span>
);

function List({ id, rows, close }: { id: string; rows: readonly Row[]; close: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <section ref={panel} id={id} className="pop connections" aria-label="Connections" tabIndex={-1}>
      <h2>Connections</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <Sign mark={r.mark} />
            <div>
              <strong>{r.name}</strong> <span className="quiet">{r.text}</span>
              {r.fix && <p>{r.fix}</p>}
            </div>
          </li>
        ))}
      </ul>
      <Link to="/settings" className="key" onClick={close}>
        <Icon name="settings" />
        Open settings
      </Link>
    </section>
  );
}

/** Tells a screen reader of a change once it has settled, and never the same thing twice in a row. */
function Spoken({ word }: { word: string }) {
  const [said, setSaid] = useState('');
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (word === 'Connecting') return;
    const t = setTimeout(() => {
      // How things stand when the page opens is no news, unless the server is gone already.
      const first = last.current === null && word !== 'Reconnecting';
      if (!first && last.current !== word) setSaid(`Connections: ${word}`);
      last.current = word;
    }, SETTLED_MS);
    return () => {
      clearTimeout(t);
    };
  }, [word]);
  return (
    <span className="only-spoken" role="status">
      {said}
    </span>
  );
}
