import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { MODELS, type Settings } from '@flight-studio/core';
import { call, queries, useAppState } from '../shared/api';
import { AppearancePanel } from '../shared/Appearance';
import { RemotePanel } from './RemotePanel';
import { Checks, errorText, Field, Key, Panel, Trouble } from '../shared/ui';

const MODEL: Record<(typeof MODELS)[number], string> = {
  '': 'Claude Code’s own choice',
  opus: 'Opus',
  sonnet: 'Sonnet (costs less)',
  haiku: 'Haiku (costs least)',
  fable: 'Fable (most capable, costs most)',
};

export function SettingsPage() {
  const state = useAppState().data;
  if (!state) return null;
  // Set elsewhere, at once: saving this form must not put them back.
  const { remote: _remote, director: _director, ...saved } = state.settings;
  return <Form saved={saved} key={JSON.stringify(saved)} />;
}
type Saved = Omit<Settings, 'remote' | 'director'>;

function Form({ saved }: { saved: Saved }) {
  const state = useAppState().data;
  const [s, setS] = useState(saved);
  const put = <K extends keyof Saved>(k: K, v: Saved[K]) => {
    setS({ ...s, [k]: v });
  };
  const save = useMutation({
    mutationFn: () => call('PUT', '/api/settings', s),
    onSuccess: () => queries.invalidateQueries(),
  });
  const changed = JSON.stringify(s) !== JSON.stringify(saved);
  return (
    <main className="page">
      <h1>Settings</h1>
      <form
        className="two"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="stack">
          <Panel title="Folders">
            <Field label="Flights folder">
              <input
                value={s.library}
                onChange={(e) => {
                  put('library', e.target.value);
                }}
                required
                spellCheck={false}
              />
            </Field>
            <Link className="key" to="/storage">
              See what your flights take
            </Link>
            <Field label="Remote Cockpit folder" hint="Only needed to film the app too.">
              <input
                value={s.remoteCockpit}
                onChange={(e) => {
                  put('remoteCockpit', e.target.value);
                }}
                spellCheck={false}
              />
            </Field>
          </Panel>
          <Panel title="Recording">
            <Field label="Monitor the game is on" hint="0 is the first monitor.">
              <input
                type="number"
                min={0}
                max={8}
                value={s.monitor}
                onChange={(e) => {
                  put('monitor', Number(e.target.value));
                }}
              />
            </Field>
            <Field label="Sound device" hint="Part of the name of the device you hear the game on.">
              <input
                value={s.audioDevice}
                onChange={(e) => {
                  put('audioDevice', e.target.value);
                }}
              />
            </Field>
            <Field label="Capture method">
              <select
                value={s.capture}
                onChange={(e) => {
                  put('capture', e.target.value === 'gfxcapture' ? 'gfxcapture' : 'ddagrab');
                }}
              >
                <option value="ddagrab">Whole screen (recommended)</option>
                <option value="gfxcapture">Game window only (new)</option>
              </select>
            </Field>
            <Field
              label="Position of the Remote Cockpit window"
              hint="Left and top in pixels, such as 1920,0. Empty: placed for you."
            >
              <input
                value={s.appWindow}
                pattern="(-?\d+,-?\d+)?"
                onChange={(e) => {
                  put('appWindow', e.target.value);
                }}
              />
            </Field>
          </Panel>
          <Panel title="Claude">
            <Field label="Model">
              <select
                value={s.model}
                onChange={(e) => {
                  const m = MODELS.find((x) => x === e.target.value);
                  if (m !== undefined) put('model', m);
                }}
              >
                {MODELS.map((m) => (
                  <option key={m} value={m}>
                    {MODEL[m]}
                  </option>
                ))}
              </select>
            </Field>
            <label className="tick">
              <input
                type="checkbox"
                checked={s.ideas}
                onChange={(e) => {
                  put('ideas', e.target.checked);
                }}
              />
              <span>
                Offer ideas by itself
                <span className="quiet">
                  When footage is ready, after a cut and after a render. Each is one small request.
                  Off: only when you ask. It also waits when a month costs more than the amount
                  below.
                </span>
              </span>
            </label>
            <Field
              label="Most one request may cost, in dollars"
              hint="Empty: no limit. A request that reaches it stops, and what it used still counts."
            >
              <input
                type="number"
                min={0.05}
                step={0.05}
                value={s.cap ?? ''}
                onChange={(e) => {
                  put('cap', e.target.value === '' ? null : Number(e.target.value));
                }}
              />
            </Field>
            <Field
              label="Tell me when a month costs more than, in dollars"
              hint="Empty: never. It only tells you, and stops nothing."
            >
              <input
                type="number"
                min={1}
                step={1}
                value={s.monthly ?? ''}
                onChange={(e) => {
                  put('monthly', e.target.value === '' ? null : Number(e.target.value));
                }}
              />
            </Field>
            <Link className="key" to="/usage">
              See what Claude used
            </Link>
          </Panel>
          {save.error && <Trouble>{errorText(save.error)}</Trouble>}
          <Key type="submit" look="main" disabled={!changed || save.isPending}>
            Save settings
          </Key>
        </div>
        <div className="stack">
          <AppearancePanel />
          <RemotePanel />
          <Panel title="On this computer">
            <Checks list={state?.tools ?? []} />
            <p className="quiet">Version {state?.version}</p>
          </Panel>
        </div>
      </form>
    </main>
  );
}
