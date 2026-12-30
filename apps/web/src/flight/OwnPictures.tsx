import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  MOST_PICTURES,
  THUMB,
  type FlightView,
  type Job,
  type KitBack,
  type KitPictures,
} from '@flight-studio/core';
import { flightUrl, isOn, keys, media, post, queries, useAppState, useJob } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { Frames } from './Frames';

const LINES = [
  { of: 'first', label: 'First line, in white', hint: '' },
  {
    of: 'second',
    label: 'Second line, in yellow, if you want one',
    hint: 'A long line makes both large lines smaller. Up to 12 letters each stay large on a phone.',
  },
  { of: 'sub', label: 'Small line under them, if you want one', hint: '' },
] as const;

export const OWN = 'Make more with your words';

/** Pictures with the user's own words, made beside those that are there. */
export function OwnPictures({
  v,
  file,
  backs,
}: {
  v: FlightView;
  file: string;
  backs: readonly KitBack[];
}) {
  const [words, setWords] = useState({ first: '', second: '', sub: '' });
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  // A shot that was cut meanwhile is not asked for.
  const on = (picked ?? backs.slice(0, 1).map((b) => b.id)).filter((x) =>
    backs.some((b) => b.id === x),
  );
  const make = useMutation({
    mutationFn: (w: KitPictures) => post<Job>(`${flightUrl(v.id)}/kit/pictures`, w),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const jobs = useAppState().data?.jobs;
  const made = jobs?.find((j) => j.id === make.data?.id)?.state === 'done';
  const busy = isOn(useJob(v.id)) || make.isPending;
  const full = on.length >= MOST_PICTURES;
  return (
    <form
      className="own-pictures"
      aria-label={OWN}
      onSubmit={(e) => {
        e.preventDefault();
        make.mutate({ file, ...words, on });
      }}
    >
      <p>The pictures above stay. Claude is not asked, so this costs nothing.</p>
      <div className="own-lines">
        {LINES.map(({ of, label, hint }) => (
          <Field key={of} label={label} {...(hint ? { hint } : {})}>
            <input
              value={words[of]}
              maxLength={60}
              onChange={(e) => {
                setWords({ ...words, [of]: e.target.value });
              }}
            />
          </Field>
        ))}
      </div>
      <fieldset className="stack">
        <legend className="only-spoken">Put them on</legend>
        <p>Put them on these. You get one picture for each, up to {MOST_PICTURES} at a time.</p>
        <div className="pictures backs">
          {backs.map((b, i) => {
            const chosen = on.includes(b.id);
            const off = !chosen && full;
            return (
              <label key={b.id} className={chosen ? 'on' : off ? 'off' : ''}>
                <input
                  type="checkbox"
                  aria-label={
                    'picture' in b ? `The design of picture ${i + 1}` : `The shot at ${clock(b.at)}`
                  }
                  checked={chosen}
                  disabled={off}
                  onChange={() => {
                    setPicked(chosen ? on.filter((x) => x !== b.id) : [...on, b.id]);
                  }}
                />
                {'picture' in b ? (
                  <img src={media(v.id, `publish/${b.picture}`)} alt="" loading="lazy" />
                ) : (
                  <Frames
                    flight={v.id}
                    w={THUMB.w}
                    h={THUMB.h}
                    at={() => ({ take: v.takes.find((t) => t.seg === b.seg), t: b.at })}
                  />
                )}
                {chosen && (
                  <span className="sign" aria-hidden="true">
                    ✓
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>
      {make.error && <Trouble>{errorText(make.error)}</Trouble>}
      <div className="row">
        <Key type="submit" icon="image" disabled={busy || !words.first.trim() || !on.length}>
          {on.length > 1 ? `Make ${on.length} pictures` : 'Make the picture'}
        </Key>
        <span role="status">{made ? 'Made. You find them above, after the others.' : ''}</span>
      </div>
    </form>
  );
}
