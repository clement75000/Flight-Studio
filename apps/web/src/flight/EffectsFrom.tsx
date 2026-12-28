import { useState } from 'react';
import type { EffectsView } from '@flight-studio/core';
import { useMutation } from '@tanstack/react-query';
import { flightUrl, keys, post, queries, useDo } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useRemoveOwn } from './own';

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

/** Claude chooses where the user's sounds play. It does so by itself for a new one; here the user can say more. */
export function Placing({ id, waiting, busy }: { id: string; waiting: boolean; busy: boolean }) {
  const [text, setText] = useState('');
  const place = useMutation({
    // After a change of the effects that is still being saved.
    scope: { id: `effects-${id}` },
    mutationFn: () => post(`${flightUrl(id)}/effects/place`, { text, again: !waiting }),
    onSuccess: () => {
      setText('');
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  return (
    <Panel icon="scissors" title="Where they play">
      <p>
        Claude chooses where each sound plays, how often, and which piece of it. The mix cuts or
        repeats it to fit.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          place.mutate();
        }}
      >
        <Field label="What should be different? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="More of the sea, and only one hit"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(waiting ? { look: 'main' as const } : {})}
          disabled={busy || place.isPending}
        >
          {waiting ? 'Place my sounds' : 'Place my sounds again'}
        </Key>
      </form>
      {place.error && <Trouble>{errorText(place.error)}</Trouble>}
      <Usual of={[{ kind: 'Placing sounds' }]} />
    </Panel>
  );
}

/** The sounds the user added, whether one plays in the film or not. */
export function Added({
  id,
  files,
  busy,
}: {
  id: string;
  files: EffectsView['files'];
  busy: boolean;
}) {
  const remove = useRemoveOwn(id);
  return (
    <>
      {files.length > 0 && (
        <ul className="files" aria-label="Sounds you added">
          {files.map((f) => {
            const file = `effects/${f.name}`;
            return (
              <li key={f.name}>
                <span className="grow wrap">{f.name}</span>
                <Key
                  icon="trash"
                  look="quiet"
                  aria-label={`Remove the file ${f.name}`}
                  title="Moves the file to the Recycle Bin"
                  disabled={busy || remove.isPending}
                  onClick={() => {
                    remove.mutate(file);
                  }}
                >
                  {remove.isPending && remove.variables === file ? 'Removing' : 'Remove'}
                </Key>
              </li>
            );
          })}
        </ul>
      )}
      {remove.error && <Trouble>It was not removed. {errorText(remove.error)}</Trouble>}
      <p role="status" className="only-spoken">
        {remove.isSuccess ? 'Moved to the Recycle Bin' : ''}
      </p>
    </>
  );
}
