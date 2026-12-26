import { useState } from 'react';
import {
  applyOps,
  describeOp,
  type Cut,
  type FlightView,
  type Op,
  type Proposal,
} from '@flight-studio/core';
import { Markdown } from '../chat/Markdown';
import { flightUrl, isOn, keys, post, queries, useDo, useJob } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useEditor } from './editor';
import { FirstCut } from './FirstCut';
import type { Player } from './player';

/** Notes to the editor. What Claude answers is a pencil mark: nothing changes until it is accepted. */
export function Assistant({ v, cut, p }: { v: FlightView; cut: Cut; p: Player }) {
  const [note, setNote] = useState('');
  const act = useDo(v.id);
  const last = useJob(v.id);
  const busy = isOn(last) && last !== null && ['note', 'critic', 'cut'].includes(last.kind);
  const ask = async (kind: 'note' | 'critic', text = '') => {
    if (!(await useEditor.getState().flush())) return;
    act.mutate(
      { kind, text },
      {
        onSuccess: () => {
          if (kind === 'note') setNote('');
        },
      },
    );
  };
  return (
    <section className="stack assistant" aria-label="Your editor">
      {v.proposal && (
        <Proposed key={JSON.stringify(v.proposal)} v={v} cut={cut} p={p} proposal={v.proposal} />
      )}
      <form
        className="note"
        onSubmit={(e) => {
          e.preventDefault();
          void ask('note', note);
        }}
      >
        <label htmlFor="note">Tell your editor what to change</label>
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
                  onClick={() => {
                    setNote(f.fix);
                    document.getElementById('note')?.focus();
                  }}
                >
                  Use as a note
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
  const [off, setOff] = useState<number[]>([]);
  const { edit, select } = useEditor();
  const chosen = proposal.ops.filter((_, i) => !off.includes(i));
  const close = async (accepted: number[] = []) => {
    await post(`${flightUrl(v.id)}/proposal/decide`, { accepted });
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
    <div className="proposed" role="region" aria-label="Claude’s proposal">
      <div className="say">
        <Markdown text={proposal.say} />
      </div>
      <ul>
        {proposal.ops.map((o, i) => (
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
        {proposal.ops.length > 0 && (
          <Key
            look="pencil"
            disabled={chosen.length === 0}
            onClick={() => {
              void close(proposal.ops.flatMap((_, i) => (off.includes(i) ? [] : [i]))).then(() => {
                edit((c) => applyOps(c, chosen));
              });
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
          {proposal.ops.length ? 'Reject all' : 'Close'}
        </Key>
      </div>
    </div>
  );
}
