import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DirectorMode } from '@flight-studio/core';
import { call, isOn, keys, post, queries, useAppState, useJob } from '../shared/api';
import { Fold } from '../shared/Fold';
import { dollars } from '../shared/format';
import { Choice } from '../shared/Choice';
import { errorText, Key, Panel, Trouble, Working } from '../shared/ui';
import { Usual } from '../usage/Usual';

const MODES: { id: DirectorMode; name: string; text: string }[] = [
  { id: 'off', name: 'Off', text: 'You move the camera yourself.' },
  { id: 'suggest', name: 'Suggest', text: 'It offers a shot. Nothing moves until you press Play.' },
  {
    id: 'auto',
    name: 'Auto',
    text: 'It plays shots by itself, only when parked with the brake set, or 1,500 ft above the ground with the autopilot on.',
  },
];
const refresh = () => queries.invalidateQueries({ queryKey: keys.state });

/** Before the flight: who moves the camera, and Claude's plan for it. */
export function Director({ brief, format }: { brief: string; format: string | null }) {
  const state = useAppState().data;
  const choose = useMutation({
    mutationFn: (mode: DirectorMode) => post('/api/director/mode', { mode }),
    onSettled: () => queries.invalidateQueries(),
  });
  const mode = choose.isPending ? choose.variables : state?.settings.director;
  return (
    <>
      <Choice
        className="three"
        legend="Who moves the camera"
        name="director"
        options={MODES}
        value={mode}
        choose={choose.mutate}
      />
      {choose.error && <Trouble>{errorText(choose.error)}</Trouble>}
      {mode !== 'off' && <ShotPlan brief={brief} format={format} />}
    </>
  );
}

function ShotPlan({ brief, format }: { brief: string; format: string | null }) {
  const plan = useAppState().data?.plan ?? null;
  const job = useJob('next', 'plan');
  const [asking, setAsking] = useState(false);
  /** A plan made just now is read; one from before is known. */
  const [known] = useState(plan !== null);
  const ask = useMutation({
    mutationFn: () => post('/api/plan', { text: brief, format }),
    onSettled: refresh,
  });
  const drop = useMutation({ mutationFn: () => call('DELETE', '/api/plan'), onSettled: refresh });
  if (job && isOn(job)) return <Working job={job} />;
  if (plan) {
    const phases = [...new Set(plan.beats.map((b) => b.phase))];
    return (
      <Panel
        icon="chart"
        title="Claude’s shot plan"
        className="shot-plan"
        aside={<span className="quiet time">{dollars(plan.cost)}</span>}
      >
        <p>{plan.say}</p>
        <Fold
          title="Its shots"
          says={plan.beats.length === 1 ? '1 shot' : `${plan.beats.length} shots`}
          open={!known}
        >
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
        </Fold>
        <div className="row">
          <Key
            onClick={() => {
              setAsking(!asking);
            }}
          >
            {asking ? 'Keep the plan' : 'Remove the plan'}
          </Key>
          {asking && (
            <>
              <Key
                disabled={drop.isPending}
                onClick={() => {
                  drop.mutate(undefined, {
                    onSuccess: () => {
                      setAsking(false);
                    },
                  });
                }}
              >
                Yes, remove it
              </Key>
              <span className="quiet">Another one has to be asked of Claude again.</span>
            </>
          )}
        </div>
        {drop.error && <Trouble>{errorText(drop.error)}</Trouble>}
      </Panel>
    );
  }
  return (
    <div className="plan-ask">
      <Key
        icon="chat"
        disabled={ask.isPending}
        onClick={() => {
          ask.mutate();
        }}
      >
        Plan the shots with Claude
      </Key>
      <p className="quiet">
        {brief.trim()
          ? 'It follows what the film is about.'
          : 'Without a plan, rules on this PC choose the shots.'}
      </p>
      <Usual of={[{ kind: 'Shot plan' }]} />
      {(ask.error ?? job?.error) && <Trouble>{errorText(ask.error ?? job?.error)}</Trouble>}
    </div>
  );
}
