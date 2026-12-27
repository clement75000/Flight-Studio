import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { call, keys, queries, useAppState, useOnPc } from '../shared/api';
import { Checks, errorText, Field, Fine, Key, Panel, Trouble } from '../shared/ui';
import { Icon } from '../shared/Icon';

/** Whether there is a flights folder: none was chosen yet, or its disk is not connected. */
export function useFolder(): 'none' | 'gone' | 'ok' {
  const state = useAppState().data;
  if (!state?.settings.library) return 'none';
  return state.tools.some((t) => t.id === 'library' && t.state === 'bad') ? 'gone' : 'ok';
}

/** Said in place of an empty list: the flights are not lost, they can't be reached. */
export function FolderGone() {
  const { data, isFetching } = useAppState();
  return (
    <main className="page narrow">
      <h1>Your flights folder can’t be found</h1>
      <Trouble>
        <p className="wrap">
          <strong>{data?.settings.library}</strong>
        </p>
        <p>
          Your flights are where they were: this folder just can’t be reached. Connect its disk and
          look again. If you moved it, choose its new place under Settings
          {data?.onPc ? '' : ' on the PC'}.
        </p>
      </Trouble>
      <div className="row">
        <Key
          look="main"
          disabled={isFetching}
          onClick={() => {
            void queries.invalidateQueries();
          }}
        >
          {isFetching ? 'Looking' : 'Look again'}
        </Key>
        <Link className="key" to="/settings#folders">
          <Icon name="settings" />
          Open Settings
        </Link>
      </div>
    </main>
  );
}

/** The first start: one question, and what this computer still lacks. */
export function FolderSetup() {
  const tools = (useAppState().data?.tools ?? []).filter((t) => t.id !== 'library');
  const lacks = tools.filter((t) => t.state !== 'ok');
  const onPc = useOnPc();
  const [path, setPath] = useState('');
  const save = useMutation({
    mutationFn: () => call('PUT', '/api/settings', { library: path.trim() }),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  if (!onPc)
    return (
      <main className="page narrow">
        <h1>Choose a flights folder first</h1>
        <p>Open Flight-Studio on the PC and choose where your flights are kept.</p>
      </main>
    );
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
        <Key icon="folder" type="submit" look="main" disabled={save.isPending}>
          {save.isPending ? 'Making it ready' : 'Use this folder'}
        </Key>
      </form>
      <Panel icon="screen" title="On this computer">
        {lacks.length > 0 ? <Checks list={lacks} /> : <p>Everything the studio needs is here.</p>}
        <Fine list={tools.filter((t) => t.state === 'ok')} />
      </Panel>
      <p className="quiet">
        Your recordings stay on this computer, and nothing is ever posted for you. Claude is sent
        small pictures and the log of a flight after you land, to make a first cut, and when you ask
        it for something. Under Settings you can turn off what happens after landing.
      </p>
    </main>
  );
}
