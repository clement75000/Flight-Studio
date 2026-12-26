import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Check, Health, Recording, RecordMode } from '@flight-studio/core';
import { call, keys, post, queries, useAppState, useFlight } from '../shared/api';
import { Checks, errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Live } from './Live';
import { Director } from './Plan';

const MODES: { id: RecordMode; name: string; text: string }[] = [
  { id: 'game', name: 'The game', text: 'The simulator, its sound and the flight data.' },
  {
    id: 'app',
    name: 'The game and Remote Cockpit',
    text: 'Films the app too, so the film can show it in a corner when you use it.',
  },
];

export function RecordPage() {
  const state = useAppState().data;
  const [params] = useSearchParams();
  const flight = params.get('flight');
  const r = state?.recording ?? null;
  useLanding(r);
  if (r && ['starting', 'recording', 'finishing'].includes(r.state))
    return <Live r={r} d={state?.director ?? null} />;
  if (!state?.settings.library)
    return (
      <main className="page narrow">
        <h1>Record a flight</h1>
        <p>
          First choose where flights are kept. <Link to="/">Choose a folder</Link>
        </p>
      </main>
    );
  return <Before last={r} flight={flight} />;
}

/** Whoever watched the recording end goes on to its flight, where the next choice is. */
function useLanding(r: Recording | null) {
  const go = useNavigate();
  const watched = useRef('');
  useEffect(() => {
    if (!r || r.test) return;
    if (r.state !== 'done') watched.current = r.state === 'failed' ? '' : r.flight;
    else if (watched.current === r.flight && !r.message)
      void go(`/flight/${encodeURIComponent(r.flight)}`);
  }, [r, go]);
}

/** Kept outside the page: a test take replaces it for ten seconds, and the choices must survive. */
const useDraft = create<{
  mode: RecordMode;
  title: string;
  set: (d: { mode?: RecordMode; title?: string }) => void;
}>((set) => ({ mode: 'game', title: '', set }));

function Before({ last, flight }: { last: Recording | null; flight: string | null }) {
  const { mode, title, set } = useDraft();
  const checks = useQuery({
    queryKey: ['checks', mode],
    queryFn: () => post<Check[]>('/api/record/check', { mode }),
    refetchInterval: 5000,
    staleTime: 0,
  });
  const test = useQuery({
    queryKey: ['test', last?.beat],
    queryFn: () => call<{ health: Health | null }>('GET', '/api/record/test'),
    enabled: last?.test === true,
  });
  const start = useMutation({
    mutationFn: (o: { test: boolean }) =>
      post<Recording>('/api/record/start', { mode, title, flight, ...o }),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const blocked = checks.data?.some((c) => c.state === 'bad') ?? true;
  return (
    <main className="page">
      <h1>{flight ? <AnotherTake id={flight} /> : 'Record a flight'}</h1>
      {last && !last.test && <Ended r={last} />}
      <div className="two">
        <div className="stack">
          <fieldset className="modes">
            <legend>What to film</legend>
            {MODES.map((m) => (
              <label key={m.id} className={mode === m.id ? 'on' : ''}>
                <input
                  type="radio"
                  name="mode"
                  checked={mode === m.id}
                  onChange={() => {
                    set({ mode: m.id });
                  }}
                />
                <span>
                  <strong>{m.name}</strong>
                  <span className="quiet">{m.text}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {!flight && (
            <Field label="Name of the flight" hint="You can change it later.">
              <input
                value={title}
                maxLength={80}
                onChange={(e) => {
                  set({ title: e.target.value });
                }}
                placeholder="Lisbon to Madeira"
              />
            </Field>
          )}
          {mode === 'app' && <Pairing />}
          <Director />
          {start.error && <Trouble>{errorText(start.error)}</Trouble>}
          <div className="row">
            <Key
              big
              look="record"
              disabled={blocked || start.isPending}
              onClick={() => {
                start.mutate({ test: false });
              }}
            >
              Start recording
            </Key>
            <Key
              big
              disabled={blocked || start.isPending}
              onClick={() => {
                start.mutate({ test: true });
              }}
            >
              Test for 10 seconds
            </Key>
          </div>
          {last?.test &&
            (last.state === 'failed' ? (
              <Trouble>{last.message}</Trouble>
            ) : (
              test.data?.health && <Verdict h={test.data.health} />
            ))}
        </div>
        <Panel title="Before you start">
          {checks.error ? (
            <Trouble>{errorText(checks.error)}</Trouble>
          ) : checks.data ? (
            <Checks list={checks.data} />
          ) : (
            <p className="quiet">Checking…</p>
          )}
        </Panel>
      </div>
    </main>
  );
}
const AnotherTake = ({ id }: { id: string }) => (
  <>Another take of {useFlight(id).data?.title ?? 'this flight'}</>
);

const WORDS = { good: 'The test is good', fair: 'The test is usable', poor: 'The test is poor' };
const ADVICE = {
  good: 'You can start.',
  fair: 'You can start, or lower the simulator’s graphics settings for a smoother picture.',
  poor: 'Lower the simulator’s graphics settings or close other programs, then test again.',
};
export const Verdict = ({ h }: { h: Health }) => (
  <div className="verdict" role="status">
    <strong>{WORDS[h.verdict]}</strong>
    <p>
      {h.text} {ADVICE[h.verdict]}
    </p>
  </div>
);

const Ended = ({ r }: { r: Recording }) => {
  const link = (
    <Link className="key" to={`/flight/${encodeURIComponent(r.flight)}`}>
      Open the flight
    </Link>
  );
  return r.state === 'failed' || r.message ? (
    <Trouble action={link}>{r.message || 'The recording failed.'}</Trouble>
  ) : (
    <div className="verdict">
      <p>Your last recording is saved.</p>
      {link}
    </div>
  );
};

function Pairing() {
  const [code, setCode] = useState('');
  const pair = useMutation({ mutationFn: () => post('/api/record/pair', { code }) });
  return (
    <details className="pairing">
      <summary>First time with Remote Cockpit? Pair the recording window</summary>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          pair.mutate();
        }}
      >
        <Field label="6-digit code shown by Remote Cockpit">
          <input
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
            autoComplete="off"
          />
        </Field>
        <Key type="submit" disabled={pair.isPending}>
          {pair.isPending ? 'Pairing…' : 'Pair'}
        </Key>
      </form>
      {pair.error && <Trouble>{errorText(pair.error)}</Trouble>}
      {pair.isSuccess && <p role="status">Paired. You won’t need this again.</p>}
    </details>
  );
}
