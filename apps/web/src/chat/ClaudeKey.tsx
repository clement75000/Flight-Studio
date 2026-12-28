import { changesIn } from '@flight-studio/core';
import { useFlight } from '../shared/api';
import { useAsks, useChats, useCurrentFlight } from './data';
import { NEXT } from './names';
import { usePanel } from './state';

/** In the top bar: shows and hides Claude's panel, and says when something waits there. */
export function ClaudeKey() {
  const flight = useCurrentFlight();
  return flight === null ? null : <One key={flight} flight={flight} />;
}

function One({ flight }: { flight: string }) {
  const { on, show } = usePanel(flight);
  const { data: chats } = useChats(flight);
  const { data: v } = useFlight(flight, flight !== NEXT);
  const working = chats?.some((c) => c.on) ?? false;
  const asks = useAsks(flight);
  const changes = changesIn(v?.proposal);
  const says = asks
    ? 'Claude asks you something'
    : working
      ? 'Claude is working'
      : changes
        ? `Claude, ${changes === 1 ? '1 change waits' : `${changes} changes wait`}`
        : v?.styleOffer
          ? 'Claude, a house style waits'
          : 'Claude';
  return (
    <button
      id="claude-key"
      type="button"
      className="bar-key claude-key"
      aria-expanded={on}
      aria-controls="claude"
      title={says}
      aria-label={says}
      onClick={() => {
        show(!on);
      }}
    >
      <span className="badged">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 5h16v11H11l-5 4v-4H4z" />
          {working && !asks && <path className="dots" d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" />}
        </svg>
        {asks && <span className="badge bad">?</span>}
        {(changes > 0 || v?.styleOffer) && !working && (
          <span className="badge">{changes || 1}</span>
        )}
      </span>
      <span className="word">Claude</span>
    </button>
  );
}
