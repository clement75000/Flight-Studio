import { memo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { ChatItem, Permit, SetupId } from '@flight-studio/core';
import { useAppState, useFlight } from '../shared/api';
import { copyText } from '../shared/copy';
import { dollars } from '../shared/format';
import { errorText, Key, SetUp, Trouble } from '../shared/ui';
import { requestText, usePermit } from './data';
import { Markdown } from './Markdown';
import { useClaude } from './state';

type Of<T extends ChatItem['t']> = Extract<ChatItem, { t: T }>;
type Group = Exclude<ChatItem, { t: 'step' }> | { t: 'steps'; n: number; of: Of<'step'>[] };

/** Steps that follow each other are one part. */
function grouped(items: readonly ChatItem[]): Group[] {
  const out: Group[] = [];
  for (const x of items) {
    const last = out.at(-1);
    if (x.t !== 'step') out.push(x);
    else if (last?.t === 'steps') last.of.push(x);
    else out.push({ t: 'steps', n: x.n, of: [x] });
  }
  return out;
}

export const Items = memo(function Items({
  flight,
  chat,
  items,
  on,
}: {
  flight: string;
  chat: string;
  items: readonly ChatItem[];
  /** Claude is at work in it. */
  on: boolean;
}) {
  return grouped(items).map((x): ReactNode => {
    switch (x.t) {
      case 'ask':
        return <Asked key={x.n} flight={flight} chat={chat} x={x} />;
      case 'say':
        return <Answer key={x.n} text={x.text} />;
      case 'steps':
        return <Steps key={x.n} of={x.of} />;
      case 'offer':
        return <Offer key={x.n} flight={flight} changes={x.changes} />;
      case 'setup':
        return <Part key={x.n} id={x.part} />;
      case 'permit':
        return x.how === null && on ? (
          <Question key={x.n} flight={flight} chat={chat} x={x} />
        ) : (
          <p key={x.n} className="chat-answered quiet">
            {ANSWERED[x.how ?? 'gone']} <span className="wrap">{x.detail}</span>
          </p>
        );
      case 'end':
        return <End key={x.n} x={x} />;
    }
  });
});

function Asked({ flight, chat, x }: { flight: string; chat: string; x: Of<'ask'> }) {
  const [whole, setWhole] = useState('');
  const { prompt } = x;
  return (
    <div className="chat-ask">
      <h3>{x.by === 'you' ? 'You' : 'The studio'}</h3>
      <p className="lines">{x.text}</p>
      {prompt !== null && (
        <details
          onToggle={(e) => {
            if (e.currentTarget.open && !whole)
              requestText(flight, chat, prompt).then(setWhole, (err: unknown) => {
                setWhole(errorText(err));
              });
          }}
        >
          <summary>Everything Claude was sent</summary>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls */}
          <pre tabIndex={0}>{whole || 'Reading it'}</pre>
        </details>
      )}
    </div>
  );
}

export const Answer = memo(function Answer({ text, going }: { text: string; going?: boolean }) {
  return (
    <div className="chat-say">
      <div className="chat-say-head">
        <h3>Claude</h3>
        {!going && <Copy text={text} />}
      </div>
      <Markdown text={text} />
    </div>
  );
});
function Copy({ text }: { text: string }) {
  const [state, setState] = useState('Copy');
  const say = (word: string) => () => {
    setState(word);
    setTimeout(() => {
      setState('Copy');
    }, 2500);
  };
  return (
    <Key
      look="quiet"
      aria-label={state === 'Copy' ? 'Copy this answer' : state}
      onClick={() => {
        copyText(text).then(say('Copied'), say('Not copied'));
      }}
    >
      {state}
    </Key>
  );
}

const SHOWN = 3;
function Steps({ of }: { of: readonly Of<'step'>[] }) {
  const line = (x: Of<'step'>) => (
    <li key={x.n}>
      {x.text}
      {x.detail && <code>{x.detail}</code>}
    </li>
  );
  const early = of.slice(0, -SHOWN);
  return (
    <div className="chat-steps">
      {early.length > 0 && (
        <details>
          <summary>
            {early.length === 1 ? '1 earlier step' : `${early.length} earlier steps`}
          </summary>
          <ul>{early.map(line)}</ul>
        </details>
      )}
      <ul>{of.slice(-SHOWN).map(line)}</ul>
    </div>
  );
}

/** Changes to the film are looked at where they wait, never taken from the conversation. */
function Offer({ flight, changes }: { flight: string; changes: number }) {
  const waits = useFlight(flight).data?.proposal;
  return (
    <div className="chat-offer">
      <p>
        <strong>
          {changes === 1 ? '1 change is proposed.' : `${changes} changes are proposed.`}
        </strong>{' '}
        Your film stays as it is until you accept them.
      </p>
      {waits && (
        <Key
          icon="chat"
          onClick={() => {
            useClaude.setState({ part: null });
          }}
        >
          Look at what waits
        </Key>
      )}
    </div>
  );
}

/** A missing part that was asked for: how installing it goes, and what to do when it failed. */
function Part({ id }: { id: SetupId }) {
  const check = useAppState().data?.tools.find((c) => c.id === id);
  if (!check) return null;
  const missing = check.setup !== undefined;
  return (
    <div className="chat-part">
      <p>
        <strong>{check.name}</strong> {missing ? 'is not installed yet.' : 'is installed.'}
      </p>
      <SetUp check={check} />
    </div>
  );
}

const ANSWERED = {
  once: 'You allowed it:',
  answer: 'You allowed this and more like it, for that answer:',
  refused: 'You refused:',
  late: 'No answer in 5 minutes, so it was refused:',
  gone: 'It ended before you answered:',
} as const;

/** Claude waits for a yes or a no. All of what it wants is shown, so nothing is allowed unseen. */
function Question({ flight, chat, x }: { flight: string; chat: string; x: Of<'permit'> }) {
  const permit = usePermit(flight, chat);
  const key = (how: Permit, words: string, look?: 'quiet') => (
    <Key
      {...(look ? { look } : {})}
      disabled={permit.isPending || permit.isSuccess}
      onClick={() => {
        permit.mutate({ question: x.id, how });
      }}
    >
      {words}
    </Key>
  );
  return (
    <section className="chat-question" aria-label="Claude asks you">
      <strong>{x.text}</strong>
      <code>{x.detail}</code>
      {permit.error && <Trouble>{errorText(permit.error)}</Trouble>}
      <div className="row">
        {key('once', 'Allow')}
        {key('refused', 'Refuse')}
        {key('answer', 'Allow until it has answered', 'quiet')}
      </div>
      <p className="quiet">
        Without an answer in 5 minutes, Claude goes on without it. What you usually allow is set
        under <Link to="/settings#may">Settings</Link>.
      </p>
    </section>
  );
}

function End({ x }: { x: Of<'end'> }) {
  const cost = x.tokens > 0 && (
    <span className="time">
      {dollars(x.cost)}, {x.tokens.toLocaleString('en-US')} tokens
    </span>
  );
  if (x.state === 'done') return <p className="chat-end quiet">{cost || 'Done'}</p>;
  if (x.state === 'stopped') return <p className="chat-end quiet">You stopped it. {cost}</p>;
  return (
    <div className="trouble">
      <span className="sign" aria-hidden="true">
        !
      </span>
      <div className="grow">
        <p className="lines">{x.error || 'It did not work.'}</p>
        {cost && <p className="quiet">{cost}</p>}
      </div>
    </div>
  );
}
