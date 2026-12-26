import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CHAT_TEXT, mayPropose, type ChatView } from '@flight-studio/core';
import { post } from '../shared/api';
import { dollars } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { NAMES, useChat, useChatJob, useReply } from './data';
import { Answer, Items } from './Items';
import { useChatWindows } from './state';

const PAGE = 60;
const NEAR = 48;

/** One conversation. Closing it changes nothing about the work. */
export function ChatWindow({
  flight,
  id,
  front,
  tools,
}: {
  flight: string;
  id: string;
  front: boolean;
  tools?: ReactNode;
}) {
  const { data: v, error } = useChat(flight, id);
  const hide = useChatWindows((s) => s.hide);
  const box = useRef<HTMLElement>(null);
  const focus = useChatWindows((s) => s.focus === id);
  useEffect(() => {
    if (!focus) return;
    box.current?.focus();
    useChatWindows.setState({ focus: '' });
  }, [focus]);
  const close = () => {
    hide(flight, id);
    document.getElementById('chats-key')?.focus();
  };
  const name = v ? NAMES[v.kind] : 'Conversation';
  return (
    <section
      ref={box}
      className={`chat-window ${front ? 'front' : ''}`}
      aria-label={v && v.title !== name ? `${name}: ${v.title}` : name}
      data-id={id}
      tabIndex={-1}
    >
      <header>
        <div className="grow">
          <h2>{v?.title ?? name}</h2>
          <p className="quiet">
            {v && v.title !== name && `${name} `}
            {v && v.cost > 0 && <span className="time">{dollars(v.cost)}</span>}
          </p>
        </div>
        {tools}
        <Key onClick={close} aria-label={`Close ${v?.title ?? name}`}>
          Close
        </Key>
      </header>
      {error && !v ? (
        <Trouble>{errorText(error)}</Trouble>
      ) : (
        v && (
          <>
            <Log flight={flight} v={v} />
            <Reply flight={flight} v={v} />
          </>
        )
      )}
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
  // A window that gets smaller or larger keeps its end in sight too.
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
        <Items flight={flight} chat={v.id} items={shown} />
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

function Reply({ flight, v }: { flight: string; v: ChatView }) {
  const text = useChatWindows((s) => s.drafts[v.id] ?? '');
  const draft = useChatWindows((s) => s.draft);
  const reply = useReply(flight, v.id);
  const job = useChatJob(v.id);
  const busy = v.on || reply.isPending;
  const last = v.items.findLast((x) => x.t === 'ask');
  const send = (words: string, fromDraft: boolean) => {
    if (busy || !words.trim()) return;
    reply.mutate(
      { text: words, fresh: v.lost },
      {
        onSuccess: () => {
          if (fromDraft) draft(v.id, '');
        },
      },
    );
  };
  const waiting = job?.state === 'waiting';
  const now = !v.on
    ? ''
    : waiting
      ? job.text || 'Waiting for its turn'
      : job?.text || 'Claude is working';
  return (
    <div className="chat-reply">
      <Announce v={v} waiting={waiting} />
      {v.on && (
        <div className="chat-now">
          <span className="grow">{now}</span>
          {job && (
            <Key
              onClick={() => {
                void post(`/api/jobs/${job.id}/stop`).catch(() => {});
              }}
            >
              Stop
            </Key>
          )}
        </div>
      )}
      {v.lost && !v.on && (
        <div className="trouble">
          <p>
            Claude Code no longer has this conversation. A new one can start from what was said
            here.
          </p>
          {last && (
            <Key
              disabled={busy}
              onClick={() => {
                send(last.text.slice(0, CHAT_TEXT), false);
              }}
            >
              Start a new one
            </Key>
          )}
        </div>
      )}
      {reply.error && <Trouble>{errorText(reply.error)}</Trouble>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text, true);
        }}
      >
        <label htmlFor={`reply-${v.id}`}>Your reply</label>
        <textarea
          id={`reply-${v.id}`}
          rows={1}
          maxLength={CHAT_TEXT}
          value={text}
          placeholder={
            mayPropose(v.kind) ? 'Ask why, or ask for a change' : 'Ask about this answer'
          }
          onChange={(e) => {
            draft(v.id, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(text, true);
          }}
        />
        <Key type="submit" look="main" disabled={busy || !text.trim()}>
          Send
        </Key>
      </form>
    </div>
  );
}

/** Tells a screen reader when something begins or ends, not every word. */
function Announce({ v, waiting }: { v: ChatView; waiting: boolean }) {
  const [was, setWas] = useState(v.on);
  const [said, setSaid] = useState('');
  if (was !== v.on) {
    setWas(v.on);
    const end = v.items.at(-1);
    setSaid(
      v.on
        ? 'Sent to Claude'
        : end?.t !== 'end' || end.state === 'stopped'
          ? 'Stopped'
          : end.state === 'done'
            ? 'Claude has answered'
            : 'Claude did not answer',
    );
  }
  return (
    <p className="only-spoken" role="status">
      {v.on && waiting ? 'Waiting for its turn' : said}
    </p>
  );
}
