import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { MODELS, type Settings } from '@flight-studio/core';
import { call, queries, useAppState } from '../shared/api';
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
  return state ? <Form saved={state.settings} key={JSON.stringify(state.settings)} /> : null;
}

function Form({ saved }: { saved: Settings }) {
  const state = useAppState().data;
  const [s, setS] = useState(saved);
  const put = <K extends keyof Settings>(k: K, v: Settings[K]) => {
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
        <div>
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
            <Field label="Video encoder">
              <select
                value={s.encoder}
                onChange={(e) => {
                  put('encoder', e.target.value === 'libx264' ? 'libx264' : 'h264_nvenc');
                }}
              >
                <option value="h264_nvenc">NVIDIA graphics card (recommended)</option>
                <option value="libx264">Processor (slows the simulator)</option>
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
          </Panel>
          {save.error && <Trouble>{errorText(save.error)}</Trouble>}
          <Key type="submit" look="main" disabled={!changed || save.isPending}>
            Save settings
          </Key>
        </div>
        <Panel title="On this computer">
          <Checks list={state?.tools ?? []} />
          <p className="quiet">Version {state?.version}</p>
        </Panel>
      </form>
    </main>
  );
}
