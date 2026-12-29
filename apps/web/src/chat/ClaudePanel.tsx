import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { changesIn, mayPropose, type FlightView } from '@flight-studio/core';
import { FirstCut } from '../flight/FirstCut';
import { useReview } from '../flight/review';
import { isOn, useFlight, useJob } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { useAsks, useChat, useChats, useCurrentFlight } from './data';
import { Earlier } from './Earlier';
import { NEXT } from './names';
import { Say } from './Say';
import { clamp, SIZES, useClaude, usePanel, waitKey, type Part, type Place } from './state';
import { Talk } from './Talk';
import { anyWaits, Rejected, Waits } from './Waits';

/** Claude's one place: what waits for you, what was said, and a box to write in. It takes room beside the
    page or under it, and covers it only on a narrow screen. */
export function ClaudePanel() {
  const flight = useCurrentFlight();
  const { on } = usePanel(flight);
  return flight !== null && on ? <Open key={flight} flight={flight} /> : null;
}

function Open({ flight }: { flight: string }) {
  const { place, show } = usePanel(flight);
  const { side, bottom, here: chosen, part, talk, turnTo, reject } = useClaude();
  const v = useFlight(flight, flight !== NEXT).data;
  const { waiting } = useReview(v);
  const { data: list = [] } = useChats(flight);
  const job = useJob(flight);
  const asks = useAsks(flight);
  const box = useRef<HTMLElement>(null);

  const newest = list.find((c) => flight === NEXT || mayPropose(c.kind) || !v?.cut)?.id ?? '';
  const here = chosen[flight] ?? newest;
  const some = v ? anyWaits(v, waiting) : false;
  // Something new that waits is shown first, whatever was on show before.
  const key = waitKey(flight, v);
  const first: Part = v?.proposal || v?.styleOffer ? 'waits' : 'talk';
  const asked = part?.of === key ? part.name : first;
  const now: Part = asked === 'waits' && !some ? 'talk' : asked;
  const turn = (name: Part) => {
    turnTo(name, key);
  };
  const open = (chat: string) => {
    talk(flight, chat);
    turn('talk');
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (place === 'sheet') el.focus();
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !el.contains(e.target as Node)) return;
      show(false);
      document.getElementById('claude-key')?.focus();
    };
    el.addEventListener('keydown', down);
    return () => {
      el.removeEventListener('keydown', down);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `show` acts on the flight, which this is made for
  }, [place, flight]);
  const size =
    place === 'side' ? { width: clamp('side', side) } : { height: clamp('bottom', bottom) };
  const changes = changesIn(v?.proposal);
  const tabs: [Part, string][] = [
    ...(some
      ? [
          ['waits', changes === 1 ? '1 change' : changes ? `${changes} changes` : 'For you'] as [
            Part,
            string,
          ],
        ]
      : []),
    ['talk', asks && now !== 'talk' ? 'Chat, a question' : 'Chat'],
    ['earlier', 'Earlier'],
  ];
  return (
    <aside
      ref={box}
      id="claude"
      className={`claude at-${place}`}
      aria-label="Claude"
      tabIndex={-1}
      style={place === 'sheet' ? undefined : size}
    >
      {place !== 'sheet' && <Edge place={place} size={place === 'side' ? side : bottom} />}
      <div className="claude-in">
        <header>
          <h2 className="only-spoken">Claude</h2>
          <div className="tabs grow" role="group" aria-label="What to show">
            {tabs.map(([name, word]) => (
              <button
                key={name}
                type="button"
                className={name === 'waits' && changes ? 'yellow' : ''}
                aria-pressed={now === name}
                onClick={() => {
                  turn(name);
                }}
              >
                {word}
              </button>
            ))}
          </div>
          <Key
            look="quiet"
            aria-label="Hide Claude"
            onClick={() => {
              show(false);
              document.getElementById('claude-key')?.focus();
            }}
          >
            Hide
          </Key>
        </header>
        <div className="claude-body">
          {now === 'waits' && v && (
            <Waits
              v={v}
              waiting={waiting}
              decided={() => {
                turnTo('waits', waitKey(flight, { proposal: null, styleOffer: v.styleOffer }));
                // Its key is gone. The keyboard stays in the panel.
                box.current?.focus();
              }}
            />
          )}
          {now === 'talk' && <Conversation flight={flight} id={here} v={v} />}
          {now === 'earlier' && <Earlier flight={flight} list={list} here={here} open={open} />}
          {now === 'again' && v && (
            <div className="waits">
              <FirstCut v={v} again />
            </div>
          )}
          {!v?.proposal && (
            <Rejected
              flight={flight}
              back={() => {
                box.current?.focus();
              }}
            />
          )}
        </div>
        <Box
          flight={flight}
          id={here}
          hasCut={Boolean(v?.cut)}
          busy={isOn(job) && job !== null && ['note', 'critic', 'cut'].includes(job.kind)}
          sent={(chat) => {
            // The key or box just used may be gone. The keyboard stays in the panel.
            if (chat !== here || document.activeElement === document.body) box.current?.focus();
            reject(flight, 0);
            open(chat);
          }}
          again={() => {
            turn('again');
          }}
        />
      </div>
    </aside>
  );
}

function Conversation({
  flight,
  id,
  v,
}: {
  flight: string;
  id: string;
  v: FlightView | undefined;
}) {
  if (id) return <One flight={flight} id={id} />;
  return (
    <div className="waits">
      <p className="quiet">
        {flight === NEXT
          ? 'When Claude plans the shots of your flight, you can read it and answer here.'
          : v?.cut
            ? 'Say what you would change in the film, its highlight or its Shorts. Claude answers with changes you can look at, and nothing is changed until you accept.'
            : 'Ask anything about this flight. Claude knows its moments and what was filmed.'}
      </p>
      {flight !== NEXT && (
        <p className="quiet">
          Claude can also look things up on the web, read the files of the flight and install a tool
          the app is missing, as far as you allow it under <Link to="/settings#may">Settings</Link>.
        </p>
      )}
    </div>
  );
}
function One({ flight, id }: { flight: string; id: string }) {
  const { data, error } = useChat(flight, id);
  if (data) return <Talk key={id} flight={flight} v={data} />;
  return error ? <Trouble>{errorText(error)}</Trouble> : null;
}

type BoxProps = Omit<Parameters<typeof Say>[0], 'v'> & { id: string };
const Box = ({ id, ...p }: BoxProps) =>
  id ? <Reply key={id} id={id} {...p} /> : <Say v={null} {...p} />;
function Reply({ id, ...p }: BoxProps) {
  const { data } = useChat(p.flight, id);
  return data ? <Say v={data} {...p} /> : null;
}

/** The edge between the page and the panel: drag it, or use the arrow keys. */
function Edge({ place, size }: { place: Place; size: number }) {
  const resize = useClaude((s) => s.resize);
  const now = clamp(place, size);
  const { min, max } = SIZES[place];
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a separator that moves is a control
    <div
      className="chat-edge"
      role="separator"
      aria-label="Size of this panel"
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
