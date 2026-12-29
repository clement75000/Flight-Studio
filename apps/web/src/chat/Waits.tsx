import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  changesIn,
  describeOp,
  describeShortChange,
  describeSound,
  STYLE_TEXT,
  type Critique,
  type FlightView,
  type Op,
  type StyleOffer,
} from '@flight-studio/core';
import { nameIn } from '../flight/names';
import { showClip, type Brings, type Waiting } from '../flight/review';
import { flightUrl, keys, post, queries } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { useBegin } from './data';
import { Markdown } from './Markdown';
import { useClaude, usePanel } from './state';

/** After this many choices there is something to learn from. */
const ENOUGH = 3;
type Finding = Critique['findings'][number];
/** What the critic saw and proposes nothing for. */
export const notes = (v: FlightView): Finding[] =>
  v.critique?.findings.filter((f) => !f.ops.length) ?? [];
export const anyWaits = (v: FlightView, waiting: Waiting | null): boolean =>
  Boolean(waiting ?? v.styleOffer) || notes(v).length > 0 || v.choices >= ENOUGH;

/** What waits for the user: proposed changes, a new house style, and what the critic noticed. Yellow is Claude's. */
export function Waits({
  v,
  waiting,
  decided,
}: {
  v: FlightView;
  waiting: Waiting | null;
  decided: () => void;
}) {
  const noted = notes(v);
  return (
    <div className="waits">
      {waiting && <Changes key={JSON.stringify(waiting.proposal)} {...{ v, waiting, decided }} />}
      {v.styleOffer && <Style key={v.styleOffer.style} v={v} offer={v.styleOffer} />}
      {!waiting && noted.length > 0 && v.critique && <p>{v.critique.verdict}</p>}
      {noted.length > 0 && <Noted v={v} list={noted} />}
      {!v.styleOffer && v.choices >= ENOUGH && <Remember v={v} />}
    </div>
  );
}

/** Leads to the room, which a narrow panel covers. */
function useRoom(v: FlightView) {
  const go = useNavigate();
  const { place, show } = usePanel(v.id);
  return (page = '/cut') => {
    void go(`/flight/${encodeURIComponent(v.id)}${page}`);
    if (place === 'sheet') show(false);
  };
}

/** The changes under the finding they answer, when the critic made them. */
function grouped(ops: readonly Op[], critique: Critique | null) {
  const left = ops.map((o) => JSON.stringify(o));
  const groups: { finding: Finding | null; at: number[] }[] = [];
  for (const finding of critique?.findings ?? []) {
    const at = finding.ops.flatMap((o) => {
      const i = left.indexOf(JSON.stringify(o));
      if (i < 0) return [];
      left[i] = '';
      return [i];
    });
    if (at.length) groups.push({ finding, at });
  }
  const rest = left.flatMap((o, i) => (o ? [i] : []));
  return rest.length ? [...groups, { finding: null, at: rest }] : groups;
}

/** One change: take it or not, why it is there, what it would bring, and a key that shows it. */
function Change({
  what,
  why,
  on,
  brings,
  tick,
  show,
}: {
  what: string;
  why: string;
  on: boolean;
  brings: readonly Brings[];
  tick: (on: boolean) => void;
  /** Not there for what can't be seen. */
  show?: () => void;
}) {
  return (
    <li>
      <label className="tick">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            tick(e.target.checked);
          }}
        />
        <span>
          <strong>{what}</strong>
          <span className="quiet">{why}</span>
          {brings.map((p) => (
            <span key={p.text} className="flagged">
              <span className="sign" aria-hidden="true">
                !
              </span>
              <span>{p.text}</span>
            </span>
          ))}
        </span>
      </label>
      {show && (
        <Key look="quiet" aria-label={`Show: ${what}`} onClick={show}>
          Show
        </Key>
      )}
    </li>
  );
}

function Changes({
  v,
  waiting,
  decided,
}: {
  v: FlightView;
  waiting: Waiting;
  decided: () => void;
}) {
  const { proposal, first } = waiting;
  const room = useRoom(v);
  const [error, setError] = useState('');
  // Twice would add its clips twice.
  const [deciding, setDeciding] = useState(false);
  const reject = useClaude((s) => s.reject);
  const all = changesIn(proposal);
  const count = all - waiting.off.length;
  const decide = (accept: boolean) => {
    setDeciding(true);
    waiting.decide(accept).then(
      () => {
        reject(v.id, accept ? 0 : all);
        decided();
      },
      (e: unknown) => {
        setDeciding(false);
        setError(errorText(e));
      },
    );
  };
  const best = waiting.highlight?.now;
  const shorts = (waiting.shorts?.now ?? []).filter((s) =>
    proposal.shorts.some((c) => c.op.short === s.id),
  );
  const row = (i: number, what: string, why: string, shown = true) => (
    <Change
      key={i}
      {...{ what, why }}
      on={!waiting.off.includes(i)}
      brings={waiting.brings[i] ?? []}
      tick={(on) => {
        waiting.tick(i, on);
      }}
      {...(shown
        ? {
            show: () => {
              room(waiting.look(i));
            },
          }
        : {})}
    />
  );
  return (
    <section className="proposed" aria-label="Claude’s proposal">
      <div className="proposed-in">
        <Markdown text={proposal.say} />
        {grouped(proposal.ops, v.critique).map(({ finding, at }) => (
          <div key={at[0]} className="change-group">
            {finding && <h3>{finding.problem}</h3>}
            <ul>
              {at.map((i) => {
                const o = proposal.ops[i]!;
                return row(
                  i,
                  describeOp(waiting.cut, o, (c) => nameIn(v, waiting.cut, c.id)),
                  o.why,
                );
              })}
            </ul>
          </div>
        ))}
        {proposal.sounds.length > 0 && (
          <div className="change-group">
            <h3>Sounds</h3>
            <ul>
              {proposal.sounds.map((c, n) =>
                row(
                  first.sounds + n,
                  describeSound(waiting.cut, c, (x) => nameIn(v, waiting.cut, x.id)),
                  c.why,
                  false,
                ),
              )}
            </ul>
            <p className="quiet">You hear changes to sounds after the next render.</p>
          </div>
        )}
        {best && (
          <div className="change-group">
            <h3>The highlight</h3>
            <ul>
              {proposal.highlight.map((o, n) =>
                row(
                  first.highlight + n,
                  describeOp(best, o, (c) => nameIn(v, best, c.id)),
                  o.why,
                ),
              )}
            </ul>
          </div>
        )}
        {shorts.map((s) => (
          <div key={s.id} className="change-group">
            <h3>Short “{s.name}”</h3>
            <ul>
              {proposal.shorts.map((c, n) =>
                c.op.short === s.id
                  ? row(first.shorts + n, describeShortChange(shorts, c), c.op.why)
                  : null,
              )}
            </ul>
          </div>
        ))}
      </div>
      {error && <Trouble>{error}</Trouble>}
      <div className="row">
        <Key
          icon="check"
          look="pencil"
          disabled={count === 0 || deciding}
          onClick={() => {
            decide(true);
          }}
        >
          {count === 1 ? 'Accept this change' : `Accept ${count} changes`}
        </Key>
        <Key
          icon="close"
          disabled={deciding}
          onClick={() => {
            decide(false);
          }}
        >
          Reject all
        </Key>
      </div>
    </section>
  );
}

/** Rejecting is one press, so it can be taken back with one. */
export function Rejected({ flight, back }: { flight: string; back: () => void }) {
  const { rejected, reject } = useClaude();
  const count = rejected[flight] ?? 0;
  const bring = useMutation({
    mutationFn: () => post(`${flightUrl(flight)}/proposal/back`),
    onSuccess: async () => {
      reject(flight, 0);
      back();
      await queries.invalidateQueries({ queryKey: keys.flight(flight) });
      await queries.invalidateQueries({ queryKey: keys.flights });
    },
  });
  if (!count) return null;
  return (
    <div className="rejected">
      <div className="row">
        <p className="grow" role="status">
          {count === 1 ? 'You rejected 1 change.' : `You rejected ${count} changes.`}
        </p>
        <Key
          disabled={bring.isPending}
          onClick={() => {
            bring.mutate();
          }}
        >
          Bring back
        </Key>
      </div>
      {bring.error && <Trouble>{errorText(bring.error)}</Trouble>}
    </div>
  );
}

function Noted({ v, list }: { v: FlightView; list: readonly Finding[] }) {
  const { draft, talk } = useClaude();
  const room = useRoom(v);
  return (
    <section className="stack noted">
      <h3>The critic also saw</h3>
      <ul>
        {list.map((f, i) => {
          const { clip } = f;
          return (
            <li key={i}>
              <strong>{f.problem}</strong>
              <p className="quiet">{f.fix}</p>
              <div className="row">
                <Key
                  onClick={() => {
                    talk(v.id, '');
                    draft(v.id, f.fix);
                    document.getElementById('claude-say')?.focus();
                  }}
                >
                  Ask for this
                </Key>
                {clip && v.cut && (
                  <Key
                    look="quiet"
                    aria-label={`Show the clip: ${f.problem}`}
                    onClick={() => {
                      showClip(clip);
                      room();
                    }}
                  >
                    Show
                  </Key>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Remember({ v }: { v: FlightView }) {
  const learn = useBegin(v.id);
  return (
    <section className="stack">
      <h3>Remember this for next time?</h3>
      <p className="quiet">
        Claude looks at what you took, turned down and changed yourself on this flight, and suggests
        a few lines about how you like your films.
      </p>
      {learn.error && <Trouble>{errorText(learn.error)}</Trouble>}
      <Key
        icon="chat"
        disabled={learn.isPending}
        onClick={() => {
          learn.mutate({ kind: 'style' });
        }}
      >
        Suggest a house style
      </Key>
    </section>
  );
}

function Style({ v, offer }: { v: FlightView; offer: StyleOffer }) {
  const [text, setText] = useState(offer.style);
  const [error, setError] = useState('');
  const answer = (style: string | null) => {
    post(`${flightUrl(v.id)}/style`, { style }).then(
      () => queries.invalidateQueries({ queryKey: keys.flight(v.id) }),
      (e: unknown) => {
        setError(errorText(e));
      },
    );
  };
  return (
    <section className="proposed" aria-label="Your house style">
      <div className="proposed-in">
        <h3>Your house style</h3>
        <p>{offer.say}</p>
        <label htmlFor="style-offer">Sent with every cut from now on. Change what you like.</label>
        <textarea
          id="style-offer"
          rows={6}
          maxLength={STYLE_TEXT}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </div>
      {error && <Trouble>{error}</Trouble>}
      <div className="row">
        <Key
          icon="check"
          look="pencil"
          onClick={() => {
            answer(text.trim());
          }}
        >
          Use this style
        </Key>
        <Key
          onClick={() => {
            answer(null);
          }}
        >
          No, thanks
        </Key>
      </div>
    </section>
  );
}
