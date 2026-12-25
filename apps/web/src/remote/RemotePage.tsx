import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { LiveState } from '@flight-studio/core';
import { Live } from '../record/Live';
import { ApiError, call, post, queries, useEvents } from '../shared/api';
import { AppearanceFold } from '../shared/Appearance';
import { useServerLink } from '../shared/server-link';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** The PC's times, moved to this device's clock: the two are seldom set alike. */
async function getLive(): Promise<LiveState> {
  const l = await call<LiveState>('GET', '/api/live');
  const off = Date.now() - l.now;
  return {
    ...l,
    recording: l.recording && { ...l.recording, startedAt: l.recording.startedAt + off },
    director: l.director && {
      ...l.director,
      next: l.director.next === null ? null : l.director.next + off,
    },
  };
}

/** The recording page on a paired phone or tablet, with this device's own choice of theme below it. */
export const RemotePage = () => (
  <div className="app">
    <div className="content">
      <Remote />
    </div>
    <AppearanceFold />
  </div>
);

function Remote() {
  const live = useQuery({
    queryKey: ['live'],
    queryFn: getLive,
    retry: false,
    // Opened before the PC was ready: it comes by itself.
    refetchInterval: (q) =>
      !q.state.data && q.state.error instanceof ApiError && q.state.error.status === 0
        ? 3000
        : false,
  });
  if (live.error instanceof ApiError && live.error.status === 401) return <Pair />;
  if (live.error && !live.data)
    return (
      <main className="page narrow">
        <Trouble
          action={
            <Key
              onClick={() => {
                void live.refetch();
              }}
            >
              Try again
            </Key>
          }
        >
          {errorText(live.error)}
        </Trouble>
      </main>
    );
  return live.data ? <Paired l={live.data} /> : null;
}

function Paired({ l }: { l: LiveState }) {
  useEvents();
  const r = l.recording;
  return (
    <>
      <LostPc />
      {r && ['starting', 'recording', 'finishing'].includes(r.state) ? (
        <Live r={r} d={l.director} />
      ) : (
        <main className="page live">
          <h1>Ready</h1>
          <p>Start the recording on your PC. The camera and the keys appear here.</p>
        </main>
      )}
    </>
  );
}

function LostPc() {
  const lost = useServerLink((s) => s.state === 'lost');
  return (
    <div className="lost-pc" role="status">
      {lost && (
        <p>
          <span className="badge" aria-hidden="true">
            !
          </span>
          Lost the PC. Reconnecting. A running recording goes on.
        </p>
      )}
    </div>
  );
}

function Pair() {
  const [code, setCode] = useState('');
  const pair = useMutation({
    mutationFn: () => post('/api/pair', { code }),
    onSuccess: () => queries.invalidateQueries(),
  });
  return (
    <main className="page narrow">
      <h1>Pair this device</h1>
      <p>In Flight-Studio on your PC, open Settings and press “Show a code”.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pair.mutate();
        }}
      >
        <Field label="6-digit code">
          <input
            className="code"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            autoComplete="off"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
        </Field>
        {pair.error && <Trouble>{errorText(pair.error)}</Trouble>}
        <Key big look="main" type="submit" disabled={pair.isPending}>
          Pair
        </Key>
      </form>
    </main>
  );
}
