import { useNavigate } from 'react-router';
import type { FlightView } from '@flight-studio/core';
import { isOn, useDo, useJob } from '../shared/api';
import { Choose } from './Ideas';

/** Which film this flight becomes: the first choice after landing, and the way to start over. */
export function FirstCut({ v, again = false }: { v: FlightView; again?: boolean }) {
  const go = useNavigate();
  const make = useDo(v.id);
  const busy = isOn(useJob(v.id, 'cut')) || make.isPending;
  return (
    <Choose
      v={v}
      step="story"
      title={again ? 'Start over' : 'Which film is it?'}
      about={
        <p>
          {again
            ? 'Claude makes a new cut from the whole flight. You can undo it.'
            : 'Choose a film, and Claude makes a first cut of it in a few minutes. You then change what you like.'}
        </p>
      }
      offer="Offer me three films"
      go={busy ? 'Claude is working' : 'Make this film'}
      example="My first landing in Madeira. Keep it under five minutes."
      cost="First cut"
      busy={busy}
      error={make.error}
      onGo={(text) => {
        make.mutate(
          { kind: 'cut', text },
          {
            onSuccess: () => {
              void go(`/flight/${encodeURIComponent(v.id)}/cut`);
            },
          },
        );
      }}
    />
  );
}
