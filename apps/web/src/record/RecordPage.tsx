import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Link, useSearchParams } from 'react-router';
import {
  SETUP_JOB,
  type Check,
  type Health,
  type JobKind,
  type LandingChoice,
  type Recording,
  type RecordMode,
} from '@flight-studio/core';
import { call, keys, post, queries, useAppState, useFlight } from '../shared/api';
import { LANDING } from '../settings/landing';
import { Choice } from '../shared/Choice';
import { Fold } from '../shared/Fold';
import { FormatPick, useFormats } from '../shared/FormatPick';
import { Checks, errorText, Field, Fine, Key, Panel, Trouble, Working } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { AfterLanding } from './AfterLanding';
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
  const on = r !== null && ['starting', 'recording', 'finishing'].includes(r.state);
  // The key that was pressed is gone with the page it was on: the new page is read from its title.
  const was = useRef(on);
  useEffect(() => {
    if (was.current !== on) document.querySelector<HTMLElement>('main h1')?.focus();
    was.current = on;
  }, [on]);
  if (state && r && on)
    return <Live r={r} d={state.director} marks={state.marks} read={state.now} />;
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

/** Kept outside the page: a test take replaces it for ten seconds, and the choices must survive. */
const useDraft = create<{
  mode: RecordMode;
  title: string;
  brief: string;
  format: string | null;
  set: (d: { mode?: RecordMode; title?: string; brief?: string; format?: string | null }) => void;
}>((set) => ({ mode: 'game', title: '', brief: '', format: null, set }));

function Before({ last, flight }: { last: Recording | null; flight: string | null }) {
  const { mode, title, brief, format: picked, set } = useDraft();
  const known = useFlight(flight ?? '', flight !== null).data;
  const formats = useFormats();
  // Another take belongs to a film that has its format; one that was removed since is no choice.
  const format = flight
    ? (known?.format?.id ?? null)
    : (formats.find((f) => f.id === picked)?.id ?? null);
  // Work that begins or ends changes the answer at once.
  const busy = useAppState().data?.jobs.filter((j) => j.state === 'running').length ?? 0;
  const checks = useQuery({
    queryKey: ['checks', mode, busy],
    queryFn: () => post<Check[]>('/api/record/check', { mode }),
    refetchInterval: 5000,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const start = useMutation({
    mutationFn: (o: { test: boolean }) =>
      post<Recording>('/api/record/start', { mode, title, brief, format, flight, ...o }),
    onSuccess: (r) => {
      if (!r.test) set({ title: '', brief: '' });
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const list = checks.data;
  const bad = list?.filter((c) => c.state === 'bad') ?? [];
  const blocked = !list || bad.length > 0;
  const working = bad.length === 1 && bad[0]?.id === 'work';
  const says = checks.error
    ? 'The checks could not be made'
    : !list
      ? 'Checking'
      : bad.length === 0
        ? 'Ready to record'
        : working
          ? 'The PC is still at work'
          : bad.length === 1
            ? '1 thing to do first'
            : `${bad.length} things to do first`;
  return (
    <main className="page record">
      <h1 tabIndex={-1}>{flight ? <AnotherTake id={flight} /> : 'Record a flight'}</h1>
      {last && !last.test && <AfterLanding r={last} />}
      {last?.test && <Tested r={last} />}
      <div className="two aside">
        <div className="cards forms">
          {!flight && (
            <Panel icon="film" title="The film">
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
              <Field
                label="What is this film about? (optional)"
                hint="Claude keeps to it when it plans the shots and makes the cut."
              >
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={brief}
                  onChange={(e) => {
                    set({ brief: e.target.value });
                  }}
                  placeholder="Lisbon to Madeira at sunset. The famous approach is the payoff."
                />
              </Field>
              <FormatPick
                formats={formats}
                value={format}
                choose={(id) => {
                  set({ format: id });
                }}
              />
            </Panel>
          )}
          <div className="stack">
            <Panel>
              <Choice
                legend="What to film"
                name="mode"
                options={MODES}
                value={mode}
                choose={(m) => {
                  set({ mode: m });
                }}
              />
              {mode === 'app' && <Pairing />}
            </Panel>
            <Panel>
              <Director brief={flight ? (known?.brief ?? '') : brief} format={format} />
            </Panel>
          </div>
        </div>
        <aside className="cards" id="ready" tabIndex={-1} aria-label={says}>
          <Ready
            list={list}
            error={checks.error}
            says={says}
            last={last?.test ? null : (last?.flight ?? null)}
          />
          {!known?.cut && <WhenYouLand />}
        </aside>
      </div>
      {/* Wherever the page is, its keys are under the hand. */}
      <div className="foot-bar">
        {start.error && <Trouble>{errorText(start.error)}</Trouble>}
        <strong className="grow" role="status">
          {bad.length === 0 ? (
            says
          ) : (
            <Key
              look="quiet"
              className="flush"
              onClick={() => {
                const ready = document.getElementById('ready');
                ready?.scrollIntoView({ block: 'start' });
                ready?.focus({ preventScroll: true });
              }}
            >
              {says}
            </Key>
          )}
        </strong>
        <Key
          icon="timer"
          big
          disabled={blocked || start.isPending}
          onClick={() => {
            start.mutate({ test: true });
          }}
        >
          Test for 10 seconds
        </Key>
        <Key
          icon="record"
          big
          look="record"
          disabled={blocked || start.isPending}
          onClick={() => {
            start.mutate({ test: false });
          }}
        >
          Start recording
        </Key>
      </div>
    </main>
  );
}

/** What needs doing or is worth knowing, and work that has to end first. What is fine is one press away. */
function Ready({
  list,
  error,
  says,
  last,
}: {
  list: readonly Check[] | undefined;
  error: Error | null;
  says: string;
  /** The last recording's flight: its work is shown with it, not a second time here. */
  last: string | null;
}) {
  const todo = list?.filter((c) => c.state !== 'ok' && c.id !== 'work') ?? [];
  // What is being set up shows how it goes in its own row.
  const shown = todo.flatMap((c) => (c.setup ? [SETUP_JOB[c.setup]] : []));
  const jobs =
    useAppState().data?.jobs.filter(
      (j) => j.state === 'running' && !shown.some((kind) => kind === j.kind),
    ) ?? [];
  const fine = list?.filter((c) => c.state === 'ok') ?? [];
  return (
    <Panel title={says}>
      {error && <Trouble>{errorText(error)}</Trouble>}
      {todo.length > 0 && <Checks list={todo} />}
      {jobs.map((j) =>
        j.flight === last && LANDS.includes(j.kind) ? (
          <p key={j.id}>
            The simulator needs the PC for itself. You can record again when the work on your last
            flight has ended.
          </p>
        ) : (
          <div key={j.id} className="stack">
            <p>The simulator needs the PC for itself. This has to end first:</p>
            <Working job={j} />
          </div>
        ),
      )}
      <Fine list={fine} />
    </Panel>
  );
}
const LANDS: readonly JobKind[] = ['prepare', 'cut', 'critic', 'render'];

function WhenYouLand() {
  const landing = useAppState().data?.settings.landing;
  // Shown from the press on, until the server's own answer is here.
  const [picked, setPicked] = useState<LandingChoice | null>(null);
  const now = picked ?? landing;
  const save = useMutation({
    mutationFn: (to: LandingChoice) => call('PUT', '/api/settings', { landing: to }),
    onSettled: async () => {
      await queries.invalidateQueries({ queryKey: keys.state });
      setPicked(null);
    },
  });
  return (
    <Panel>
      <Fold as="h2" title="When you land" says={LANDING.find((x) => x.id === now)?.name ?? ''}>
        <Choice
          className="one"
          legend={<span className="only-spoken">When you land</span>}
          name="landing"
          options={LANDING}
          value={now}
          choose={(to) => {
            setPicked(to);
            save.mutate(to);
          }}
        />
      </Fold>
      {save.error && <Trouble>{errorText(save.error)}</Trouble>}
      <Usual
        of={[
          { kind: 'First cut', name: 'First cut' },
          { kind: 'Critic', name: 'Critic' },
        ]}
      />
    </Panel>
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
const HOUR = 3_600_000;
/** What the test showed, above everything, as the page begins there. After an hour it says nothing about now. */
function Tested({ r }: { r: Recording }) {
  const now = useAppState().data?.now ?? 0;
  const test = useQuery({
    queryKey: ['test', r.beat],
    queryFn: () => call<{ health: Health | null }>('GET', '/api/record/test'),
  });
  if (now - r.beat > HOUR) return null;
  if (r.state === 'failed')
    return (
      <Trouble>
        <strong>The test did not work</strong>
        <p>{r.message} Look at the checks, then test again.</p>
      </Trouble>
    );
  if (test.error) return <Trouble>{errorText(test.error)}</Trouble>;
  if (!test.data) return null;
  const h = test.data.health;
  if (!h) return <Trouble>The test was filmed but could not be measured. Test again.</Trouble>;
  return (
    <div className="verdict" role="status">
      <strong>{WORDS[h.verdict]}</strong>
      <p>
        {h.text} {ADVICE[h.verdict]}
      </p>
    </div>
  );
}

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
