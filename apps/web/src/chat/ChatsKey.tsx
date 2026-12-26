import { useEffect, useRef, useState } from 'react';
import { CHAT_TEXT, type ChatSummary } from '@flight-studio/core';
import { dollars } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { NAMES, NEXT, useChatJob, useChats, useCurrentFlight, useQuestion } from './data';
import { useChatWindows } from './state';

/** In the top bar: the conversations of the flight on the page. */
export function ChatsKey() {
  const flight = useCurrentFlight();
  return flight === null ? null : <Menu key={flight} flight={flight} />;
}

function Menu({ flight }: { flight: string }) {
  const [on, setOn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const key = useRef<HTMLButtonElement>(null);
  const { data } = useChats(flight);
  const working = data?.some((c) => c.on) ?? false;
  useEffect(() => {
    if (!on) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOn(false);
    };
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOn(false);
      key.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', down);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', down);
    };
  }, [on]);
  return (
    <div className="chat-menu" ref={box}>
      <button
        ref={key}
        id="chats-key"
        type="button"
        className="bar-key chats-key"
        aria-expanded={on}
        aria-controls="chat-list"
        title="Chats"
        aria-label={working ? 'Chats, Claude is working' : 'Chats'}
        onClick={() => {
          setOn(!on);
        }}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 5h16v11H11l-5 4v-4H4z" />
          {working && <path className="dots" d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" />}
        </svg>
        <span className="word">Chats</span>
      </button>
      {on && (
        <List
          flight={flight}
          list={data ?? []}
          done={() => {
            setOn(false);
          }}
        />
      )}
    </div>
  );
}

function List({
  flight,
  list,
  done,
}: {
  flight: string;
  list: readonly ChatSummary[];
  done: () => void;
}) {
  const open = useChatWindows((s) => s.open[flight]) ?? [];
  const { show, hideAll } = useChatWindows();
  return (
    <div id="chat-list" className="pop chat-list" role="group" aria-label="Conversations">
      {flight !== NEXT && <Ask flight={flight} done={done} />}
      {list.length === 0 && (
        <p className="quiet">
          {flight === NEXT
            ? 'When Claude plans the shots of your flight, you can read it and answer here.'
            : 'When you ask Claude for a cut, a note or a publish kit, you can read it and answer here.'}
        </p>
      )}
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => {
                show(flight, c.id);
                done();
              }}
            >
              <strong>{c.title}</strong>
              <span className="quiet">
                <State c={c} /> <span className="time">{dollars(c.cost)}</span>
                {open.includes(c.id) && <span className="tag">Open</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <Key
          onClick={() => {
            hideAll(flight);
          }}
        >
          Close all windows
        </Key>
      )}
    </div>
  );
}

function State({ c }: { c: ChatSummary }) {
  const job = useChatJob(c.id);
  if (c.on) return job?.state === 'waiting' ? 'Waiting for its turn' : 'Claude is working';
  const at = new Date(c.at).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return c.title === NAMES[c.kind] ? at : `${NAMES[c.kind]}, ${at}`;
}

function Ask({ flight, done }: { flight: string; done: () => void }) {
  const text = useChatWindows((s) => s.drafts[flight] ?? '');
  const { draft, show } = useChatWindows();
  const ask = useQuestion(flight);
  const send = () => {
    if (!text.trim() || ask.isPending) return;
    ask.mutate(text, {
      onSuccess: (job) => {
        draft(flight, '');
        if (job.chat) show(flight, job.chat);
        done();
      },
    });
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor="question">Ask Claude about this flight</label>
      <textarea
        id="question"
        rows={2}
        maxLength={CHAT_TEXT}
        value={text}
        placeholder="Which moment would you open with?"
        onChange={(e) => {
          draft(flight, e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
        }}
      />
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      <Key type="submit" disabled={!text.trim() || ask.isPending}>
        Ask
      </Key>
    </form>
  );
}
