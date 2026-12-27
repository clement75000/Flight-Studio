import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { AppState } from '@flight-studio/core';
import { call, queries, useAppState } from '../shared/api';
import { AppearancePanel } from '../shared/Appearance';
import { Checks, errorText, Fine, Key, Panel, Trouble } from '../shared/ui';
import { ChartFoxPanel } from './ChartFoxPanel';
import { change, changes, clashes, NOTHING, settle, useDraft, type Saved } from './draft';
import { FormatsPart } from './FormatsPart';
import { ClaudePart, FoldersPart, RecordingPart } from './parts';
import { RemotePanel } from './RemotePanel';

/** What each setting is called on this page. */
const NAME: Partial<Record<keyof Saved, string>> = {
  landing: 'When you land',
  charts: 'Find the charts first',
  style: 'Your house style',
  formats: 'Your formats',
  model: 'Model',
  cap: 'Most one request may cost',
  monthly: 'Tell me when a month passes',
  library: 'Flights folder',
  remoteCockpit: 'Remote Cockpit folder',
  monitor: 'Monitor the game is on',
  audioDevice: 'Sound device',
  capture: 'Capture method',
  appWindow: 'Position of the Remote Cockpit window',
};

/** How long "Settings saved" stays. */
const SAID_MS = 5000;

export function SettingsPage() {
  const state = useAppState().data;
  return state ? <Form state={state} /> : null;
}

function Form({ state }: { state: AppState }) {
  const { onPc, tools, settings: saved } = state;
  const [draft, edit] = useDraft();
  const mine = changes(draft, saved);
  const changed = Object.keys(mine).length > 0;
  const save = useMutation({
    mutationFn: (sent: Partial<Saved>) => call('PUT', '/api/settings', sent),
    onSuccess: async (_, sent) => {
      await queries.invalidateQueries();
      edit((d) => settle(d, sent));
    },
  });
  const twice = save.isPending ? [] : clashes(draft, saved);
  const part = {
    s: { ...saved, ...mine },
    put: <K extends keyof Saved>(k: K, v: Saved[K]) => {
      if (!save.isPending) save.reset();
      edit((d) => change(d, saved, k, v));
    },
  };
  useLeaving(changed);
  useEffect(() => {
    // A link from another page may lead to one part of this one.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  const done = save.isSuccess && !changed;
  const { reset } = save;
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(reset, SAID_MS);
    return () => {
      clearTimeout(t);
    };
  }, [done, reset]);
  return (
    <main className="page">
      <div className="head">
        <h1>Settings</h1>
        <nav className="on-page" aria-label="Parts of this page">
          <a href="#claude">Claude</a>
          <a href="#formats">Formats</a>
          <a href="#folders">Folders</a>
          <a href="#recording">Recording</a>
          <a href="#appearance">Appearance</a>
          {onPc && <a href="#remote">Remote access</a>}
          <a href="#computer">{onPc ? 'This computer' : 'The PC'}</a>
        </nav>
      </div>
      <form
        className="settings"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save.mutate(mine);
        }}
      >
        <div className="two">
          <div className="stack">
            <ClaudePart {...part} />
            <FormatsPart {...part} />
            <FoldersPart {...part} onPc={onPc} />
            <RecordingPart {...part} />
          </div>
          <div className="stack">
            <AppearancePanel />
            {onPc && <RemotePanel />}
            {onPc && <ChartFoxPanel />}
            <Panel title={onPc ? 'On this computer' : 'On the PC'} id="computer">
              <Checks list={tools.filter((c) => c.state !== 'ok')} />
              <Fine list={tools.filter((c) => c.state === 'ok')} />
              <p className="quiet">Version {state.version}</p>
            </Panel>
          </div>
        </div>
        <p className="only-spoken" role="status">
          {changed ? 'Not saved yet' : done ? 'Settings saved' : ''}
        </p>
        {(changed || done) && (
          <div className="foot-bar">
            {save.error && <Trouble>{errorText(save.error)}</Trouble>}
            {twice.length > 0 && (
              <p className="clash">
                Also changed somewhere else since: {twice.map((k) => NAME[k] ?? k).join(', ')}. Save
                keeps yours, Undo takes the other.
              </p>
            )}
            <strong className="grow">{changed ? 'Not saved yet' : 'Settings saved'}</strong>
            {changed && (
              <>
                <Key
                  disabled={save.isPending}
                  onClick={() => {
                    edit(() => NOTHING);
                    save.reset();
                  }}
                >
                  Undo the changes
                </Key>
                <Key type="submit" look="main" disabled={save.isPending}>
                  Save settings
                </Key>
              </>
            )}
          </div>
        )}
      </form>
    </main>
  );
}

/** The browser asks before the page is closed with something unsaved. */
function useLeaving(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    addEventListener('beforeunload', ask);
    return () => {
      removeEventListener('beforeunload', ask);
    };
  }, [unsaved]);
}
