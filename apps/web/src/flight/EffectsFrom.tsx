import { useState } from 'react';
import { useDo } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';

/** Claude says which sounds the film lacks, and the words to look for them with. */
export function Ideas({ id, again, busy }: { id: string; again: boolean; busy: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(id);
  return (
    <Panel icon="wave" title="What is missing">
      <p>
        Claude looks at your cut and says which sounds would help it, with words to search for.
        {again && ' New ideas replace the ones without a sound.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate({ kind: 'effects', text });
        }}
      >
        <Field label="What do you have in mind? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="The coast should feel alive"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy || ask.isPending}
        >
          {again ? 'Ask Claude again' : 'Ask Claude'}
        </Key>
      </form>
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      <Usual of={[{ kind: 'Sound effects' }]} />
    </Panel>
  );
}
