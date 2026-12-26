import { memo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { ChatItem } from '@flight-studio/core';
import { useEditor } from '../flight/editor';
import { dollars } from '../shared/format';
import { errorText, Key } from '../shared/ui';
import { requestText } from './data';
import { Markdown } from './Markdown';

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
}: {
  flight: string;
  chat: string;
  items: readonly ChatItem[];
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
        return <Offer key={x.n} flight={flight} changes={x.changes} ways={x.ways} />;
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
        navigator.clipboard.writeText(text).then(say('Copied'), say('Not copied'));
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

/** Changes to the film are looked at and accepted in the cutting room, never here. */
function Offer({ flight, changes, ways }: { flight: string; changes: number; ways: number }) {
  const go = useNavigate();
  return (
    <div className="chat-offer">
      <p>
        <strong>
          {ways > 1
            ? `There are ${ways} ways to choose from.`
            : changes === 1
              ? '1 change is proposed.'
              : `${changes} changes are proposed.`}
        </strong>{' '}
        Your film stays as it is until you accept.
      </p>
      <Key
        onClick={() => {
          useEditor.getState().show('editor');
          void go(`/flight/${encodeURIComponent(flight)}/cut`);
        }}
      >
        Open your editor
      </Key>
    </div>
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
