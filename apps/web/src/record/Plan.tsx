import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DirectorMode } from '@flight-studio/core';
import { call, isOn, keys, post, queries, useAppState, useJob } from '../shared/api';
import { dollars } from '../shared/format';
import { errorText, Field, Key, Panel, Trouble, Working } from '../shared/ui';
import { Usual } from '../usage/Usual';

const MODES: { id: DirectorMode; name: string; text: string }[] = [
  { id: 'off', name: 'Off', text: 'You move the camera yourself.' },
  { id: 'suggest', name: 'Suggest', text: 'It offers a shot. Nothing moves until you press Play.' },
  {
    id: 'auto',
    name: 'Auto',
    text: 'It plays shots by itself, only when parked with the brake set, or above 1,500 ft with the autopilot on.',
  },
];
const refresh = () => queries.invalidateQueries({ queryKey: keys.state });

/** Before the flight: who moves the camera, and Claude's plan for it. */
export function Director() {
  const state = useAppState().data;
  const choose = useMutation({
    mutationFn: (mode: DirectorMode) => post('/api/director/mode', { mode }),
    onSettled: () => queries.invalidateQueries(),
  });
  const mode = choose.isPending ? choose.variables : state?.settings.director;
  return (
    <>
      <fieldset className="modes three">
        <legend>Who moves the camera</legend>
        {MODES.map((m) => (
          <label key={m.id} className={mode === m.id ? 'on' : ''}>
            <input
              type="radio"
              name="director"
              checked={mode === m.id}
              onChange={() => {
                choose.mutate(m.id);
              }}
            />
            <span>
              <strong>{m.name}</strong>
              <span className="quiet">{m.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {choose.error && <Trouble>{errorText(choose.error)}</Trouble>}
      {mode !== 'off' && <ShotPlan />}
    </>
  );
}

function ShotPlan() {
  const plan = useAppState().data?.plan ?? null;
  const job = useJob('next', 'plan');
  const [text, setText] = useState('');
  const ask = useMutation({ mutationFn: () => post('/api/plan', { text }), onSettled: refresh });
  const drop = useMutation({ mutationFn: () => call('DELETE', '/api/plan'), onSettled: refresh });
  if (job && isOn(job)) return <Working job={job} />;
  if (plan) {
    const phases = [...new Set(plan.beats.map((b) => b.phase))];
    return (
      <Panel
        title="Claude’s shot plan"
        className="shot-plan"
        aside={<span className="quiet time">{dollars(plan.cost)}</span>}
      >
        <p>{plan.say}</p>
        <dl>
          {phases.map((p) => (
            <div key={p}>
              <dt>{p}</dt>
              {plan.beats
                .filter((b) => b.phase === p)
                .map((b, i) => (
                  <dd key={i}>
                    <strong>{b.title}</strong> <span className="quiet">{b.why}</span>
                  </dd>
                ))}
            </div>
          ))}
        </dl>
        <Key
          disabled={drop.isPending}
          onClick={() => {
            drop.mutate();
          }}
        >
          Remove the plan
        </Key>
      </Panel>
    );
  }
  return (
    <form
      className="plan-form"
      onSubmit={(e) => {
        e.preventDefault();
        ask.mutate();
      }}
    >
      <Field
        label="Plan the shots with Claude (optional)"
        hint="Without a plan, rules on this PC choose the shots."
      >
        <textarea
          rows={2}
          maxLength={2000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          placeholder="Lisbon to Madeira at sunset. The famous approach is the payoff."
        />
      </Field>
      {(ask.error ?? job?.error) && <Trouble>{errorText(ask.error ?? job?.error)}</Trouble>}
      <Key type="submit" disabled={ask.isPending}>
        Plan the shots
      </Key>
      <Usual of={[{ kind: 'Shot plan' }]} />
    </form>
  );
}
