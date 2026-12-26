import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { FlightView } from '@flight-studio/core';
import { isOn, useDo, useJob } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';

export function FirstCut({ v, again = false }: { v: FlightView; again?: boolean }) {
  const [wish, setWish] = useState('');
  const go = useNavigate();
  const make = useDo(v.id);
  const busy = isOn(useJob(v.id, 'cut'));
  return (
    <Panel title={again ? 'Start over' : 'First cut'}>
      <p>
        {again
          ? 'Claude makes a new cut from the whole flight. You can undo it.'
          : 'Claude looks at the flight, finds its story and chooses the clips. It takes a few minutes; you then change what you like.'}
      </p>
      {!again && v.held && <p>{v.held}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          make.mutate(
            { kind: 'cut', text: wish },
            {
              onSuccess: () => {
                void go(`/flight/${encodeURIComponent(v.id)}/cut`);
              },
            },
          );
        }}
      >
        <Field label="Anything it should know? (optional)">
          <textarea
            rows={3}
            maxLength={2000}
            value={wish}
            onChange={(e) => {
              setWish(e.target.value);
            }}
            placeholder="My first landing in Madeira. Keep it under five minutes."
          />
        </Field>
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        <Key
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy || make.isPending}
        >
          {busy ? 'Claude is working' : again ? 'Make a new cut' : 'Make a first cut'}
        </Key>
        <Usual of={[{ kind: 'First cut' }]} />
      </form>
    </Panel>
  );
}
