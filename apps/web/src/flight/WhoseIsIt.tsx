import { useState } from 'react';
import type { Terms } from '@flight-studio/core';
import { Choice } from '../shared/Choice';
import { Field, Key } from '../shared/ui';
import { LICENCE } from './music';

/** Whose a file is decides what the video may be used for, and what its description must say. */
export function WhoseIsIt({
  id,
  what,
  count = 1,
  now,
  open,
  busy,
  save,
}: {
  id: string;
  what: 'music' | 'sound';
  /** How many files the answer is for. */
  count?: number;
  now: { readonly licence: string | null; readonly credit: string };
  /** It is asked now. Else it is there to change. */
  open: boolean;
  busy: boolean;
  save: (t: Terms) => void;
}) {
  const [licence, setLicence] = useState<Terms['licence'] | undefined>(
    LICENCE.find((l) => l.id === now.licence)?.id,
  );
  const [credit, setCredit] = useState(now.credit);
  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (licence) save({ licence, credit });
      }}
    >
      <Choice
        legend={count > 1 ? `Where are these ${count} files from?` : `Where is this ${what} from?`}
        name={`licence-${id}`}
        options={LICENCE}
        value={licence}
        choose={setLicence}
      />
      {licence === 'cc-by' && (
        <Field
          label={count > 1 ? 'The credits they ask for' : 'The credit it asks for'}
          hint="It goes into the description of your video."
        >
          <input
            value={credit}
            maxLength={500}
            onChange={(e) => {
              setCredit(e.target.value);
            }}
          />
        </Field>
      )}
      <Key
        icon="check"
        type="submit"
        look="main"
        disabled={busy || !licence || (licence === 'cc-by' && !credit.trim())}
      >
        {count > 1 ? 'Use these files' : `Use this ${what}`}
      </Key>
    </form>
  );
  return open ? (
    form
  ) : (
    <details>
      <summary>Change where it is from</summary>
      {form}
    </details>
  );
}
