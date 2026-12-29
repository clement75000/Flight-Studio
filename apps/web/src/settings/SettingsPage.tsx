import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import type { AppState } from '@flight-studio/core';
import { call, queries, useAppState } from '../shared/api';
import { AppearancePanel } from '../shared/Appearance';
import { TabPanel, Tabs, useTab, type Tab } from '../shared/Tabs';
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
  effort: 'Effort',
  work: 'Model and effort for each kind of work',
  may: 'What Claude may do',
  thumbnails: 'Thumbnails for each video',
  cap: 'Most one request may cost',
  monthly: 'Tell me when a month passes',
  library: 'Flights folder',
  remoteCockpit: 'Remote Cockpit folder',
  monitor: 'Monitor the game is on',
  audioDevice: 'Sound device',
  capture: 'Capture method',
  appWindow: 'Position of the Remote Cockpit window',
};

const ON_PC = [
  'claude',
  'formats',
  'folders',
  'recording',
  'appearance',
  'remote',
  'computer',
] as const;
const ON_DEVICE = ['claude', 'formats', 'folders', 'recording', 'appearance', 'computer'] as const;
/** Where a link from another page leads, when that is only a part of a tab. */
const INSIDE = { spending: 'claude', may: 'claude', chartfox: 'computer' } as const;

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
  const [open, setOpen] = useTab<(typeof ON_PC)[number]>(onPc ? ON_PC : ON_DEVICE, { on: INSIDE });
  const { hash } = useLocation();
  useEffect(() => {
    // A link from another page may lead to one part of a tab.
    if (hash.slice(1) in INSIDE) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  /** A field that can't be saved as it is. It may be on another tab: that one opens, and says why. */
  const wrong = useRef<HTMLInputElement>(null);
  useEffect(() => {
    wrong.current?.reportValidity();
    wrong.current = null;
  }, [open]);
  const tabs: Tab<(typeof ON_PC)[number]>[] = [
    { id: 'claude', name: 'Claude', icon: 'chat' },
    { id: 'formats', name: 'Formats', icon: 'film' },
    { id: 'folders', name: 'Folders', icon: 'folder' },
    { id: 'recording', name: 'Recording', icon: 'record' },
    { id: 'appearance', name: 'Appearance', icon: 'palette' },
    ...(onPc ? [{ id: 'remote', name: 'Remote access', icon: 'phone' } as const] : []),
    {
      id: 'computer',
      icon: 'screen',
      name: onPc ? 'This computer' : 'The PC',
      needs: tools.some((c) => c.state === 'bad') && 'something is needed',
    },
  ];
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
      <h1>Settings</h1>
      <Tabs label="Settings" tabs={tabs} open={open} onOpen={setOpen} />
      <form
        className="settings"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const bad = e.currentTarget.querySelector<HTMLInputElement>(
            ':is(input, select, textarea):invalid',
          );
          const on = tabs.find((t) => bad?.closest(`#part-${t.id}`))?.id;
          // One that is folded away is shown first: the browser can't point at what is hidden.
          for (let f = bad?.closest('details'); f; f = f.parentElement?.closest('details'))
            f.open = true;
          if (!bad) {
            if (changed) save.mutate(mine);
          } else if (!on || on === open) bad.reportValidity();
          else {
            wrong.current = bad;
            setOpen(on);
          }
        }}
      >
        <TabPanel id="claude" className="cards forms" open={open === 'claude'}>
          <ClaudePart {...part} />
        </TabPanel>
        <TabPanel id="formats" className="cards forms" open={open === 'formats'}>
          <FormatsPart {...part} />
        </TabPanel>
        <TabPanel id="folders" className="cards forms" open={open === 'folders'}>
          <FoldersPart {...part} onPc={onPc} />
        </TabPanel>
        <TabPanel id="recording" className="cards forms" open={open === 'recording'}>
          <RecordingPart {...part} />
        </TabPanel>
        <TabPanel id="appearance" className="cards forms" open={open === 'appearance'}>
          <AppearancePanel />
        </TabPanel>
        {onPc && (
          <TabPanel id="remote" className="cards forms" open={open === 'remote'}>
            <RemotePanel />
          </TabPanel>
        )}
        <TabPanel id="computer" className="cards forms" open={open === 'computer'}>
          <Panel icon="screen" title={onPc ? 'On this computer' : 'On the PC'} id="computer">
            <Checks list={tools.filter((c) => c.state !== 'ok')} />
            <Fine list={tools.filter((c) => c.state === 'ok')} />
            <p className="quiet">Version {state.version}</p>
          </Panel>
          <ChartFoxPanel />
        </TabPanel>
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
                  icon="undo"
                  disabled={save.isPending}
                  onClick={() => {
                    edit(() => NOTHING);
                    save.reset();
                  }}
                >
                  Undo the changes
                </Key>
                <Key icon="check" type="submit" look="main" disabled={save.isPending}>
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
