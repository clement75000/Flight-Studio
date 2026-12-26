import { useEffect, useRef } from 'react';
import { Key } from '../shared/ui';
import { ChatWindow } from './ChatWindow';
import { useChats, useCurrentFlight } from './data';
import { clamp, useChatWindows, usePlace, WIDTH } from './state';

const NONE: string[] = [];

/** The open conversations, docked on the right: they take room instead of covering anything. */
export function ChatDock() {
  const flight = useCurrentFlight();
  const open = useChatWindows((s) => (flight === null ? undefined : s.open[flight])) ?? NONE;
  const { front, side, away, putAway, hide } = useChatWindows();
  const place = usePlace();
  const box = useRef<HTMLElement>(null);
  const shown = open.includes(front) ? front : open.at(-1);
  useEffect(() => {
    const el = box.current;
    if (!el || flight === null) return;
    const down = (e: KeyboardEvent) => {
      const id = (e.target as HTMLElement).closest('.chat-window')?.getAttribute('data-id');
      if (e.key !== 'Escape' || !id) return;
      hide(flight, id);
      document.getElementById('chats-key')?.focus();
    };
    el.addEventListener('keydown', down);
    return () => {
      el.removeEventListener('keydown', down);
    };
  }, [flight, hide, open.length, away]);
  if (flight === null || open.length === 0) return null;
  if (away)
    return place === 'sheet' ? null : (
      <Rail
        flight={flight}
        open={open}
        show={() => {
          putAway(false);
          useChatWindows.setState({ focus: shown ?? '' });
        }}
      />
    );
  return (
    <aside
      ref={box}
      className={`chat-dock at-${place}`}
      aria-label="Conversations with Claude"
      style={place === 'sheet' ? undefined : { width: clamp(side) }}
    >
      {place === 'side' && <Edge size={side} />}
      <div className="chat-windows">
        {open.map((id, i) => (
          <ChatWindow
            key={`${flight}/${id}`}
            flight={flight}
            id={id}
            front={id === shown}
            tools={
              place === 'side' && i === 0 ? (
                <Key
                  aria-label="Hide the chats"
                  onClick={() => {
                    putAway(true);
                    setTimeout(() => document.getElementById('chat-rail')?.focus());
                  }}
                >
                  Hide
                </Key>
              ) : undefined
            }
          />
        ))}
      </div>
    </aside>
  );
}

/** What is left of hidden windows: a key at the right edge that brings them back. */
function Rail({
  flight,
  open,
  show,
}: {
  flight: string;
  open: readonly string[];
  show: () => void;
}) {
  const working = useChats(flight).data?.some((c) => c.on && open.includes(c.id)) ?? false;
  const words = open.length === 1 ? 'Show the chat' : `Show ${open.length} chats`;
  return (
    <aside className="chat-dock at-side chat-rail" aria-label="Conversations with Claude">
      <button id="chat-rail" type="button" onClick={show}>
        {working ? `${words}, Claude is working` : words}
      </button>
    </aside>
  );
}

/** The edge between the page and the windows: drag it, or use the arrow keys. */
function Edge({ size }: { size: number }) {
  const resize = useChatWindows((s) => s.resize);
  const now = clamp(size);
  const { min, max } = WIDTH;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a separator that moves is a control
    <div
      className="chat-edge"
      role="separator"
      aria-label="Size of the conversations"
      aria-orientation="vertical"
      aria-valuenow={now}
      aria-valuemin={min}
      aria-valuemax={clamp(max)}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- as above
      tabIndex={0}
      onKeyDown={(e) => {
        const to: Record<string, number> = {
          ArrowLeft: now + 24,
          ArrowRight: now - 24,
          Home: min,
          End: max,
        };
        const next = to[e.key];
        if (next === undefined) return;
        e.preventDefault();
        resize(next);
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(innerWidth - e.clientX);
      }}
    />
  );
}
