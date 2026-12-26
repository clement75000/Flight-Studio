import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { call, keys, queries, useAppState } from '../shared/api';
import { Checks, errorText, Field, Key, Panel, Trouble } from '../shared/ui';

/** The first start: one question, and what this computer still lacks. */
export function FolderSetup() {
  const tools = useAppState().data?.tools ?? [];
  const [path, setPath] = useState('');
  const save = useMutation({
    mutationFn: () => call('PUT', '/api/settings', { library: path.trim() }),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  return (
    <main className="page narrow">
      <h1>Where should your flights be kept?</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field
          label="Flights folder"
          hint="Pick a disk with room: a two-hour flight takes about 15 GB. The folder is made if it isn't there."
        >
          <input
            value={path}
            onChange={(e) => {
              setPath(e.target.value);
            }}
            placeholder="D:\Flights"
            required
            spellCheck={false}
          />
        </Field>
        {save.error && <Trouble>{errorText(save.error)}</Trouble>}
        <Key type="submit" look="main" disabled={save.isPending}>
          Use this folder
        </Key>
      </form>
      <Panel title="On this computer">
        <Checks list={tools.filter((t) => t.id !== 'library')} />
      </Panel>
      <p className="quiet">
        Everything stays on this computer. Claude gets the log of a flight, and small pictures of
        it, to offer you ideas and to do what you ask. Under Settings you can choose that it waits
        to be asked. Your films are never uploaded for you.
      </p>
    </main>
  );
}
