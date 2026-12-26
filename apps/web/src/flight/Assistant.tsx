import { useEffect, useRef, useState } from 'react';
import {
  applyOps,
  askFor,
  describeOp,
  type Cut,
  type FlightView,
  type Op,
  type Proposal,
  type Way,
} from '@flight-studio/core';
import { Markdown } from '../chat/Markdown';
import { call, flightUrl, isOn, keys, queries, useDo, useJob } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useEditor } from './editor';
import { FirstCut } from './FirstCut';
import { useIdeas } from './Ideas';
import type { Player } from './player';

/** Notes to the editor. What Claude answers is a pencil mark: nothing changes until it is accepted. */
export function Assistant({ v, cut, p }: { v: FlightView; cut: Cut; p: Player }) {
  const [note, setNote] = useState('');
  const act = useDo(v.id);
  const ideas = useIdeas(v, 'change');
  const last = useJob(v.id);
  const busy = isOn(last) && last !== null && ['note', 'critic', 'cut'].includes(last.kind);
  const ask = async (kind: 'note' | 'critic', text = '') => {
    if (!(await useEditor.getState().flush())) return;
    act.mutate(
      { kind, text },
      {
        onSuccess: () => {
          if (text === note) setNote('');
        },
      },
    );
  };
  return (
    <section className="stack assistant" aria-label="Your editor">
      {v.proposal && (
        <Proposed key={JSON.stringify(v.proposal)} v={v} cut={cut} p={p} proposal={v.proposal} />
      )}
      {!v.proposal && (
        <div className="stack offered" role="region" aria-label="Ideas for the cut">
          <h2>What next?</h2>
          {ideas.list.length > 0 && (
            <ul>
              {ideas.list.map((x) => (
                <li key={x.title}>
                  <div className="grow">
                    <strong>{x.title}</strong>
                    <p className="quiet">{x.pitch}</p>
                  </div>
                  <Key
                    aria-label={`Try it: ${x.title}`}
                    disabled={busy || act.isPending}
                    onClick={() => {
                      void ask('note', askFor(x, ''));
                    }}
                  >
                    Try it
                  </Key>
                </li>
              ))}
            </ul>
          )}
          {ideas.looking ? (
            <p role="status">Claude is looking for ideas.</p>
          ) : (
            <Key
              disabled={busy}
              onClick={() => {
                void useEditor
                  .getState()
                  .flush()
                  .then((ok) => {
                    if (ok) ideas.ask.mutate(note);
                  });
              }}
            >
              {ideas.list.length ? 'Offer me others' : 'Offer me ideas'}
            </Key>
          )}
          {ideas.ask.error && <Trouble>{errorText(ideas.ask.error)}</Trouble>}
          <p className="quiet">
            Claude answers with ways to do it. The film changes only when you accept one.
          </p>
        </div>
      )}
      <form
        className="note"
        onSubmit={(e) => {
          e.preventDefault();
          void ask('note', note);
        }}
      >
        <label htmlFor="note">Or tell your editor what to change</label>
        <textarea
          id="note"
          rows={2}
          maxLength={4000}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
          placeholder="Shorter taxi, and more exteriors in the climb"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && note.trim())
              void ask('note', note);
          }}
        />
        <div className="row">
          <Key type="submit" look="main" disabled={busy || act.isPending || !note.trim()}>
            Send the note
          </Key>
          <Key
            disabled={busy || act.isPending}
            onClick={() => {
              void ask('critic');
            }}
          >
            Ask a critic
          </Key>
        </div>
        <Usual
          of={[
            { kind: 'Ideas', name: 'Ideas' },
            { kind: 'Note to the editor', name: 'Note' },
            { kind: 'Critic', name: 'Critic' },
          ]}
        />
        {act.error && <Trouble>{errorText(act.error)}</Trouble>}
      </form>
      {v.critique && (
        <div className="stack critique">
          <h2>The critic</h2>
          <p>{v.critique.verdict}</p>
          <ul>
            {v.critique.findings.map((f, i) => (
              <li key={i}>
                <div className="grow">
                  <strong>{f.problem}</strong>
                  <p className="quiet">{f.fix}</p>
                </div>
                <Key
                  disabled={busy}
                  aria-label={`Try it: ${f.fix}`}
                  onClick={() => {
                    void ask('note', f.fix);
                  }}
                >
                  Try it
                </Key>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="over">
        <summary>Start over with a new cut</summary>
        <FirstCut v={v} again />
      </details>
    </section>
  );
}

const NOTHING: Way = { title: '', gives: '', ops: [] };
function Proposed({
  v,
  cut,
  p,
  proposal,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  proposal: Proposal;
}) {
  const { way, look } = useEditor();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    look(0);
    // The choice comes first, wherever the side was scrolled to when the note was sent.
    box.current?.scrollIntoView({ block: 'start' });
  }, [look]);
  const { ways } = proposal;
  return (
    <div ref={box} className="proposed" role="region" aria-label="Claude’s proposal">
      <div className="say">
        <Markdown text={proposal.say} />
      </div>
      {ways.length > 1 && (
        <fieldset className="modes ideas">
          <legend>Choose a way</legend>
          {ways.map((w, i) => (
            <label key={i} className={way === i ? 'on' : ''}>
              <input
                type="radio"
                name="way"
                checked={way === i}
                onChange={() => {
                  look(i);
                }}
              />
              <span>
                <strong>{w.title}</strong>
                <span className="quiet">{w.gives}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <Changes key={way} v={v} cut={cut} p={p} ops={(ways[way] ?? NOTHING).ops} />
    </div>
  );
}

/** The changes of one way, each to keep or leave out. */
function Changes({ v, cut, p, ops }: { v: FlightView; cut: Cut; p: Player; ops: readonly Op[] }) {
  const [off, setOff] = useState<number[]>([]);
  const { edit, select } = useEditor();
  const chosen = ops.filter((_, i) => !off.includes(i));
  const close = async () => {
    await call('DELETE', `${flightUrl(v.id)}/proposal`);
    await queries.invalidateQueries({ queryKey: keys.flight(v.id) });
  };
  const look = (o: Op) => {
    const id = 'clip' in o ? o.clip : o.after;
    const at = p.placed.find((x) => x.id === id);
    if (at) {
      select(at.id);
      p.show({ kind: 'film', at: at.from });
    }
  };
  return (
    <>
      <ul>
        {ops.map((o, i) => (
          <li key={i}>
            <label className="tick">
              <input
                type="checkbox"
                checked={!off.includes(i)}
                onChange={(e) => {
                  setOff(e.target.checked ? off.filter((n) => n !== i) : [...off, i]);
                }}
              />
              <span>
                <strong>{describeOp(cut, o)}</strong>
                <span className="quiet">{o.why}</span>
              </span>
            </label>
            <Key
              look="quiet"
              onClick={() => {
                look(o);
              }}
            >
              Show
            </Key>
          </li>
        ))}
      </ul>
      <div className="row">
        {ops.length > 0 && (
          <Key
            look="pencil"
            disabled={chosen.length === 0}
            onClick={() => {
              edit((c) => applyOps(c, chosen));
              void close();
            }}
          >
            {chosen.length === 1 ? 'Accept this change' : `Accept ${chosen.length} changes`}
          </Key>
        )}
        <Key
          onClick={() => {
            void close();
          }}
        >
          {ops.length ? 'Leave it as it is' : 'Close'}
        </Key>
      </div>
    </>
  );
}
