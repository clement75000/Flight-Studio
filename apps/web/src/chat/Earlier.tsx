import type { ChatSummary } from '@flight-studio/core';
import { dollars } from '../shared/format';
import { Key } from '../shared/ui';
import { useChatJob } from './data';
import { NAMES, NEXT } from './names';

/** The conversations of a flight, the newest first. */
export function Earlier({
  flight,
  list,
  here,
  open,
}: {
  flight: string;
  list: readonly ChatSummary[];
  here: string;
  open: (chat: string) => void;
}) {
  return (
    <div className="earlier" role="group" aria-label="Conversations">
      {flight !== NEXT && list.length > 0 && (
        <Key
          icon="chat"
          onClick={() => {
            open('');
          }}
        >
          Start a new conversation
        </Key>
      )}
      {list.length === 0 && (
        <p className="quiet">
          {flight === NEXT
            ? 'When Claude plans the shots of your flight, you can read it and answer here.'
            : 'Everything you ask Claude about this flight is kept here.'}
        </p>
      )}
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              aria-current={c.id === here}
              onClick={() => {
                open(c.id);
              }}
            >
              <strong>{c.title}</strong>
              <span className="quiet">
                <State c={c} /> <span className="time">{dollars(c.cost)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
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
