import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { FlightView } from '@flight-studio/core';
import { useClaude } from '../chat/state';
import { isOn, useDo, useJob } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { FormatPick, useFormats } from '../shared/FormatPick';
import { Usual } from '../usage/Usual';
import { useOrigin } from './OriginCut';

export function FirstCut({ v, again = false }: { v: FlightView; again?: boolean }) {
  // Kept while the user looks around. What was said before the flight, or to a request that failed, is there already.
  const of = `${again ? 'again' : 'cut'} ${v.id}`;
  const wish = useClaude((s) => s.drafts[of]) ?? (again ? '' : v.brief);
  const draft = useClaude((s) => s.draft);
  const formats = useFormats(v.format);
  const [picked, pick] = useState<string | null | undefined>();
  const format = picked === undefined ? (v.format?.id ?? null) : picked;
  const go = useNavigate();
  const make = useDo(v.id);
  const begin = (film: boolean) => {
    make.mutate(
      { kind: 'cut', text: wish, format, film },
      {
        onSuccess: () => {
          if (again) draft(of, '');
          void go(`/flight/${encodeURIComponent(v.id)}/cut`);
        },
      },
    );
  };
  const busy = isOn(useJob(v.id, 'cut'));
  // A cut that is there already, and costs nothing, goes before one by Claude.
  const offer = useOrigin(v)?.offer;
  const main = !again && !offer;
  return (
    <Panel icon="scissors" title={again ? 'Start over' : 'First cut'}>
      <p>
        {again
          ? 'Claude makes a new cut from the whole flight. You can undo it.'
          : 'Claude finds the story and chooses the clips. It takes a few minutes; you then change what you like. Or have the film rendered at once, and change it afterwards.'}
      </p>
      {!again && v.held && <p>{v.held}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          begin(false);
        }}
      >
        <FormatPick formats={formats} value={format} choose={pick} />
        <Field label="Anything it should know? (optional)">
          <textarea
            rows={2}
            maxLength={2000}
            value={wish}
            onChange={(e) => {
              draft(of, e.target.value);
            }}
            placeholder="My first landing in Madeira. Keep it under five minutes."
          />
        </Field>
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        <div className="row cut-key">
          <Key
            icon="scissors"
            type="submit"
            {...(main ? { look: 'main' as const } : {})}
            disabled={busy || make.isPending}
          >
            {busy ? 'Claude is working' : again ? 'Make a new cut' : 'Make a first cut'}
          </Key>
          {!again && !busy && (
            <Key
              icon="film"
              disabled={make.isPending}
              onClick={() => {
                begin(true);
              }}
            >
              Make the finished film
            </Key>
          )}
          <Usual
            of={[{ kind: 'First cut' }]}
            {...(again
              ? {}
              : {
                  first:
                    'A long flight costs more. Afterwards the amount is beside the flight’s name.',
                })}
          />
        </div>
      </form>
    </Panel>
  );
}
