import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { askFor, type FlightView, type Idea, type IdeaStep, type Job } from '@flight-studio/core';
import { flightUrl, isOn, keys, post, queries, useJob } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';

const NONE: readonly Idea[] = [];

/** What Claude offers for a step, and asking for it. */
export function useIdeas(v: FlightView, step: IdeaStep) {
  const looking = isOn(useJob(v.id, 'ideas'));
  const ask = useMutation({
    mutationFn: (text: string) => post<Job>(`${flightUrl(v.id)}/ideas/${step}`, { text }),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  return { list: v.ideas[step] ?? NONE, looking: looking || ask.isPending, ask };
}

interface Props {
  v: FlightView;
  step: IdeaStep;
  title: string;
  /** What this choice decides. */
  about: ReactNode;
  /** The key that asks for ideas, and the one that goes on with the choice. */
  offer: string;
  go: string;
  example: string;
  /** What going on usually costs. */
  cost: string;
  busy: boolean;
  error: unknown;
  onGo: (text: string) => void;
}
/** One step's choice: Claude's ideas, the user's own, or one with a touch of the other. */
export function Choose(p: Props) {
  const ideas = useIdeas(p.v, p.step);
  // New ideas are a new choice; the words typed stay.
  const [own, setOwn] = useState('');
  return (
    <Panel title={p.title}>
      {p.about}
      <Choice key={JSON.stringify(ideas.list)} p={p} ideas={ideas} own={own} setOwn={setOwn} />
    </Panel>
  );
}

function Choice({
  p,
  ideas: { list, looking, ask },
  own,
  setOwn,
}: {
  p: Props;
  ideas: ReturnType<typeof useIdeas>;
  own: string;
  setOwn: (text: string) => void;
}) {
  const [n, setN] = useState(0);
  const idea = list[n] ?? null;
  const ready = idea !== null || own.trim() !== '';
  const another = () => {
    ask.mutate(own);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !p.busy) p.onGo(askFor(idea, own));
      }}
    >
      {list.length > 0 && (
        <fieldset className="modes ideas">
          <legend>Claude’s ideas, or yours</legend>
          {list.map((x, i) => (
            <label key={x.title} className={n === i ? 'on' : ''}>
              <input
                type="radio"
                name={`idea-${p.step}`}
                checked={n === i}
                onChange={() => {
                  setN(i);
                }}
              />
              <span>
                <strong>{x.title}</strong>
                <span className="quiet">{x.pitch}</span>
              </span>
            </label>
          ))}
          <label className={idea ? 'mine' : 'mine on'}>
            <input
              type="radio"
              name={`idea-${p.step}`}
              checked={!idea}
              onChange={() => {
                setN(list.length);
              }}
            />
            <span>
              <strong>My own idea</strong>
            </span>
          </label>
        </fieldset>
      )}
      {looking && (
        <p role="status">
          Claude is looking for {list.length ? 'other' : 'three'} ideas. You can also go on with
          your own.
        </p>
      )}
      <Field label={idea ? 'Add a touch of your own (optional)' : 'Your own idea'}>
        <textarea
          rows={2}
          maxLength={2000}
          value={own}
          onChange={(e) => {
            setOwn(e.target.value);
          }}
          placeholder={p.example}
        />
      </Field>
      {Boolean(p.error ?? ask.error) && <Trouble>{errorText(p.error ?? ask.error)}</Trouble>}
      <div className="row">
        {list.length === 0 && !looking && !own.trim() ? (
          <Key look="main" disabled={p.busy} onClick={another}>
            {p.offer}
          </Key>
        ) : (
          <>
            <Key type="submit" look="main" disabled={p.busy || !ready}>
              {p.go}
            </Key>
            <Key disabled={p.busy || looking} onClick={another}>
              {list.length ? 'Offer me others' : p.offer}
            </Key>
          </>
        )}
      </div>
      <Usual
        of={[
          { kind: 'Ideas', name: 'Ideas' },
          { kind: p.cost, name: p.cost },
        ]}
      />
    </form>
  );
}
