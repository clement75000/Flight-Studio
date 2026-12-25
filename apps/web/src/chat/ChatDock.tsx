import { useEffect, useRef } from 'react';
import { Key } from '../shared/ui';
import { ChatWindow } from './ChatWindow';
import { useCurrentFlight } from './data';
import { clamp, SIZES, useChatWindows, usePlace, type Place } from './state';
import './chat.css';

const NONE: string[] = [];

/** The open conversations, beside the page or under it: they take room instead of covering anything. */
export function ChatDock() {
  const flight = useCurrentFlight();
  const open = useChatWindows((s) => (flight === null ? undefined : s.open[flight])) ?? NONE;
  const { front, side, bottom, move, hide } = useChatWindows();
  const { place, canMove } = usePlace();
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
  }, [flight, hide, open.length]);
  if (flight === null || open.length === 0) return null;
  const size =
    place === 'side' ? { width: clamp('side', side) } : { height: clamp('bottom', bottom) };
  return (
    <aside
      ref={box}
      className={`chat-dock at-${place}`}
      aria-label="Conversations with Claude"
      style={place === 'sheet' ? undefined : size}
    >
      {place !== 'sheet' && <Edge place={place} size={place === 'side' ? side : bottom} />}
      <div className="chat-windows">
        {open.map((id, i) => (
          <ChatWindow
            key={`${flight}/${id}`}
            flight={flight}
            id={id}
            front={id === shown}
            tools={
              canMove && i === 0 ? (
                <Key
                  onClick={() => {
                    move(place === 'side' ? 'bottom' : 'side');
                  }}
                >
                  {place === 'side' ? 'Move down' : 'Move to the side'}
                </Key>
              ) : undefined
            }
          />
        ))}
      </div>
    </aside>
  );
}

/** The edge between the page and the windows: drag it, or use the arrow keys. */
function Edge({ place, size }: { place: Place; size: number }) {
  const resize = useChatWindows((s) => s.resize);
  const now = clamp(place, size);
  const { min, max } = SIZES[place];
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a separator that moves is a control
    <div
      className="chat-edge"
      role="separator"
      aria-label="Size of the conversations"
      aria-orientation={place === 'side' ? 'vertical' : 'horizontal'}
      aria-valuenow={now}
      aria-valuemin={min}
      aria-valuemax={clamp(place, max)}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- as above
      tabIndex={0}
      onKeyDown={(e) => {
        const to: Record<string, number> = {
          [place === 'side' ? 'ArrowLeft' : 'ArrowUp']: now + 24,
          [place === 'side' ? 'ArrowRight' : 'ArrowDown']: now - 24,
          Home: min,
          End: max,
        };
        const next = to[e.key];
        if (next === undefined) return;
        e.preventDefault();
        resize(place, next);
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(place, place === 'side' ? innerWidth - e.clientX : innerHeight - e.clientY);
      }}
    />
  );
}
