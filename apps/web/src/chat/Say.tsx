import { useState } from 'react';
import { CHAT_TEXT, mayPropose, type ChatView } from '@flight-studio/core';
import { post } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useBegin, useChatJob, useReply } from './data';
import { NEXT } from './names';
import { useClaude } from './state';

/** The one place to write to Claude: it goes on with the conversation on show, or begins one. */
export function Say({
  flight,
  v,
  hasCut,
  busy,
  sent,
  again,
}: {
  flight: string;
  v: ChatView | null;
  hasCut: boolean;
  /** Claude is at work on this flight's film. */
  busy: boolean;
  sent: (chat: string) => void;
  again: () => void;
}) {
  const of = v?.id ?? flight;
  const text = useClaude((s) => s.drafts[of] ?? '');
  const draft = useClaude((s) => s.draft);
  const reply = useReply(flight, v?.id ?? '');
  const begin = useBegin(flight);
  const stop = busy || v?.on === true || reply.isPending || begin.isPending;
  const error = reply.error ?? begin.error;
  const start = (kind: 'note' | 'critic' | 'question', words = '') => {
    begin.mutate(
      { kind, text: words },
      {
        onSuccess: (job) => {
          if (words) draft(of, '');
          if (job.chat) sent(job.chat);
        },
      },
    );
  };
  const goOn = (words: string, fromDraft: boolean) => {
    if (!v) return;
    reply.mutate(
      { text: words, fresh: v.lost },
      {
        onSuccess: () => {
          if (fromDraft) draft(of, '');
          sent(v.id);
        },
      },
    );
  };
  const send = () => {
    if (stop || !text.trim()) return;
    if (v) goOn(text, true);
    else start(hasCut ? 'note' : 'question', text);
  };
  const last = v?.items.findLast((x) => x.t === 'ask');
  if (!v && flight === NEXT) return null;
  return (
    <div className="chat-reply">
      {v && <Now v={v} />}
      {v?.lost && !v.on && (
        <div className="trouble">
          <p>
            Claude Code no longer has this conversation. A new one can start from what was said
            here.
          </p>
          {last && (
            <Key
              disabled={stop}
              onClick={() => {
                goOn(last.text.slice(0, CHAT_TEXT), false);
              }}
            >
              Start a new one
            </Key>
          )}
        </div>
      )}
      {error && <Trouble>{errorText(error)}</Trouble>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor="claude-say">
          {v
            ? 'Your reply'
            : hasCut
              ? 'Tell Claude what to change'
              : 'Ask Claude about this flight'}
        </label>
        <textarea
          id="claude-say"
          rows={1}
          maxLength={CHAT_TEXT}
          value={text}
          placeholder={
            !v
              ? hasCut
                ? 'Shorter taxi, and more exteriors in the climb'
                : 'Which moment would you open with?'
              : mayPropose(v.kind)
                ? 'Ask why, or ask for a change'
                : 'Ask about this answer'
          }
          onChange={(e) => {
            draft(of, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
          }}
        />
        <Key icon="send" type="submit" look="main" disabled={stop || !text.trim()}>
          Send
        </Key>
      </form>
      {hasCut && (
        <div className="row">
          <Key
            icon="chat"
            disabled={stop}
            onClick={() => {
              start('critic');
            }}
          >
            Ask a critic
          </Key>
          <Key icon="scissors" look="quiet" onClick={again}>
            New cut
          </Key>
        </div>
      )}
      {hasCut && !v?.on && (
        <Usual
          of={[
            { kind: 'Note to the editor', name: 'Note' },
            { kind: 'Critic', name: 'Critic' },
          ]}
        />
      )}
    </div>
  );
}

/** What Claude does now, with its Stop key. */
function Now({ v }: { v: ChatView }) {
  const job = useChatJob(v.id);
  const waiting = job?.state === 'waiting';
  return (
    <>
      <Announce v={v} waiting={waiting} />
      {v.on && (
        <div className="chat-now">
          <span className="grow">
            {job?.text || (waiting ? 'Waiting for its turn' : 'Claude is working')}
          </span>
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
    </>
  );
}

/** Tells a screen reader when something begins or ends, not every word. */
function Announce({ v, waiting }: { v: ChatView; waiting: boolean }) {
  const asks = v.on && v.items.some((x) => x.t === 'permit' && x.how === null);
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
      {asks ? 'Claude asks you something' : v.on && waiting ? 'Waiting for its turn' : said}
    </p>
  );
}
