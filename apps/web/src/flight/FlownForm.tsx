import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { flownSchema, lacking, type ChartsView, type Flown } from '@flight-studio/core';
import { call, flightUrl, keys, queries } from '../shared/api';
import { Fold } from '../shared/Fold';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { tidy } from './charts';

/** What the charts are looked for with. Claude reads it from the footage; the user has the last word. */
export function FlownForm({
  id,
  data,
  busy,
  able,
  find,
}: {
  id: string;
  data: ChartsView;
  busy: boolean;
  able: boolean;
  find: () => void;
}) {
  const [typed, setTyped] = useState<Flown>(data.flown);
  const next = tidy(typed);
  const changed = JSON.stringify(next) !== JSON.stringify(tidy(data.flown));
  const save = useMutation({
    mutationFn: async ({ search }: { search: boolean }) => {
      await call('PUT', `${flightUrl(id)}/charts`, { flown: next });
      if (search) find();
    },
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.flight(id) }),
  });
  const fits = flownSchema.safeParse(next);
  const more =
    fits.success &&
    lacking({ flown: fits.data, list: data.list.filter((c) => c.by === 'own') }).length > 0;
  /** Without both airports there is nothing to look for: they are asked for at once. */
  const ends = [data.flown.from.icao, data.flown.to.icao].filter(Boolean);
  const end = (which: 'from' | 'to', name: string) => {
    const set = (part: Partial<Flown['from']>) => {
      setTyped({ ...typed, [which]: { ...typed[which], ...part } });
    };
    return (
      <fieldset className="flown">
        <legend>{name}</legend>
        <Field label="Airport">
          <input
            value={typed[which].icao}
            maxLength={8}
            placeholder={which === 'from' ? 'LPMA' : 'GCTS'}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              set({ icao: e.target.value });
            }}
          />
        </Field>
        <Field label="Runway">
          <input
            value={typed[which].runway}
            maxLength={4}
            placeholder={which === 'from' ? '05' : '07'}
            autoComplete="off"
            onChange={(e) => {
              set({ runway: e.target.value });
            }}
          />
        </Field>
        <Field label="Stand">
          <input
            value={typed[which].stand}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => {
              set({ stand: e.target.value });
            }}
          />
        </Field>
      </fieldset>
    );
  };
  const route = (what: 'sid' | 'star' | 'approach', label: string, example: string) => (
    <Field label={label}>
      <input
        value={typed[what]}
        maxLength={60}
        placeholder={example}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setTyped({ ...typed, [what]: e.target.value });
        }}
      />
    </Field>
  );
  return (
    <Fold
      panel
      as="h2"
      icon="takeoff"
      title="What was flown"
      says={changed ? 'Not saved yet' : ends.join(' to ')}
      open={ends.length < 2}
    >
      <p className="quiet wrap">
        {data.told
          ? 'As you wrote it.'
          : data.seen ||
            'Claude reads this from the footage. You can also write it yourself: what is empty is not looked for.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ search: able && more });
        }}
      >
        {end('from', 'From')}
        {route('sid', 'Departure route (SID)', 'NIDUL 1W')}
        {end('to', 'To')}
        {route('star', 'Arrival route (STAR)', 'ORTI1G')}
        {route('approach', 'Approach', 'ILS Z')}
        {changed && (
          <>
            {!fits.success && (
              <Trouble>
                An airport has four letters, such as LPMA. A runway has a number up to 36, and a
                letter if it has one, such as 07 or 23L.
              </Trouble>
            )}
            <p className="quiet">
              Charts that were found for something else leave this list. Your own files stay.
            </p>
            <div className="row">
              <Key type="submit" look="main" disabled={busy || save.isPending || !fits.success}>
                {able && more ? 'Save and find the charts' : 'Save'}
              </Key>
              {able && more && (
                <Key
                  disabled={busy || save.isPending || !fits.success}
                  onClick={() => {
                    save.mutate({ search: false });
                  }}
                >
                  Only save
                </Key>
              )}
              <Key
                icon="undo"
                look="quiet"
                onClick={() => {
                  setTyped(data.flown);
                  save.reset();
                }}
              >
                Undo
              </Key>
            </div>
          </>
        )}
      </form>
      {save.error && <Trouble>It was not saved. {errorText(save.error)}</Trouble>}
    </Fold>
  );
}
