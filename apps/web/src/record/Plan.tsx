import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DirectorMode, ShotPlan } from '@flight-studio/core';
import { call, isOn, keys, post, queries, useAppState, useJob } from '../shared/api';
import { dollars } from '../shared/format';
import { errorText, Field, Key, Trouble, Working } from '../shared/ui';
import { Usual } from '../usage/Usual';

const MODES: { id: DirectorMode; name: string; text: string }[] = [
  { id: 'off', name: 'Off', text: 'You move the camera yourself.' },
  {
    id: 'suggest',
    name: 'Suggest',
    text: 'It offers shots to choose from. Nothing moves until you press one.',
  },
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

/** Claude offers three plans; the one that is chosen can be changed until the recording starts. */
function ShotPlan() {
  const state = useAppState().data;
  const plans = state?.plans ?? [];
  const plan = state?.plan ?? null;
  const job = useJob('next', 'plan');
  const [text, setText] = useState('');
  const ask = useMutation({ mutationFn: () => post('/api/plan', { text }), onSettled: refresh });
  const choose = useMutation({
    mutationFn: (n: number | null) =>
      n === null ? call('DELETE', '/api/plan') : post('/api/plan/choose', { n }),
    onSettled: refresh,
  });
  if (job && isOn(job)) return <Working job={job} />;
  const chosen = plan ? plans.findIndex((p) => sameBeats(p, plan)) : -1;
  // A plan from before there were several to choose from.
  const list = plan && chosen < 0 ? [{ ...plan, title: 'The plan you have' }, ...plans] : plans;
  const now = plan && chosen < 0 ? 0 : chosen;
  const error = choose.error ?? ask.error ?? job?.error;
  return (
    <>
      {list.length > 0 && (
        <fieldset className="modes ideas plans">
          <legend>
            Choose a shot plan {plan && <span className="quiet time">{dollars(plan.cost)}</span>}
          </legend>
          {list.map((p, i) => (
            <label key={i} className={now === i ? 'on' : ''}>
              <input
                type="radio"
                name="plan"
                checked={now === i}
                disabled={choose.isPending}
                onChange={() => {
                  choose.mutate(i - (list.length - plans.length));
                }}
              />
              <span>
                <strong>{p.title}</strong>
                <span className="quiet">{p.say}</span>
              </span>
            </label>
          ))}
          <label className={plan ? 'mine' : 'mine on'}>
            <input
              type="radio"
              name="plan"
              checked={!plan}
              disabled={choose.isPending}
              onChange={() => {
                choose.mutate(null);
              }}
            />
            <span>
              <strong>No plan</strong>
              <span className="quiet">Rules on this PC choose the shots.</span>
            </span>
          </label>
        </fieldset>
      )}
      {plan && <Beats plan={plan} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate();
        }}
      >
        <Field
          label="What is this flight about? (optional)"
          {...(list.length
            ? {}
            : {
                hint: 'Claude offers three shot plans to choose from. Without one, rules on this PC choose the shots.',
              })}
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
        {error && <Trouble>{errorText(error)}</Trouble>}
        <Key type="submit" disabled={ask.isPending}>
          {list.length ? 'Offer me others' : 'Offer me three plans'}
        </Key>
        <Usual of={[{ kind: 'Shot plan' }]} />
      </form>
    </>
  );
}
const sameBeats = (a: ShotPlan, b: ShotPlan) =>
  a.say === b.say && JSON.stringify(a.beats) === JSON.stringify(b.beats);

function Beats({ plan }: { plan: ShotPlan }) {
  const phases = [...new Set(plan.beats.map((b) => b.phase))];
  return (
    <details className="shot-plan">
      <summary>See its {plan.beats.length} shots</summary>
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
    </details>
  );
}
