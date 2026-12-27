import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { RemoteView } from '@flight-studio/core';
import { call, post, queries, useNow } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';

type Device = RemoteView['devices'][number];
type Run = (what: () => Promise<unknown>, then?: () => void) => void;
const paired = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Lets a laptop, phone or tablet on this network use the app. */
export function RemotePanel() {
  const { data: v, error } = useQuery({
    queryKey: ['remote'],
    queryFn: () => call<RemoteView>('GET', '/api/remote'),
    refetchInterval: 3000, // a device may pair at any moment
  });
  const act = useMutation({
    mutationFn: (what: () => Promise<unknown>) => what(),
    onSettled: () => queries.invalidateQueries(),
  });
  const run: Run = (what, then) => {
    act.mutate(what, { onSuccess: () => then?.() });
  };
  return (
    <Panel
      icon="phone"
      title="Remote access"
      id="remote"
      aside={
        v && (
          <Key
            disabled={act.isPending}
            onClick={() => {
              run(() => call('PUT', '/api/settings', { remote: !v.on }));
            }}
          >
            {v.on ? 'Turn off' : 'Turn on'}
          </Key>
        )
      }
    >
      {!v && error && <Trouble>{errorText(error)}</Trouble>}
      {v && (
        <>
          {v.on ? (
            <LetIn v={v} busy={act.isPending} run={run} />
          ) : (
            <p className="quiet">
              Opens the whole app on your laptop, phone or tablet, on your own network. Only devices
              you pair can use it. The page isn’t encrypted, so turn it on only on a network you
              trust.
            </p>
          )}
          {act.error ? (
            <Trouble>{errorText(act.error)}</Trouble>
          ) : (
            v.problem && <Trouble>{v.problem}</Trouble>
          )}
          <Devices list={v.devices} on={v.on} busy={act.isPending} run={run} />
        </>
      )}
    </Panel>
  );
}

/** Two things to do on the other device. */
function LetIn({ v, busy, run }: { v: RemoteView; busy: boolean; run: Run }) {
  const [address, ...others] = v.addresses;
  if (!address)
    return (
      <Trouble>
        This PC is on no network now, so no device can reach it. Connect it to your own network
        first.
      </Trouble>
    );
  return (
    <>
      <ol className="let-in">
        <li>
          On the other device, on the same network, open
          <strong className="address wrap">{address}</strong>
          {others.length > 0 && (
            <span className="quiet wrap">If that fails, try {others.join(' or ')}.</span>
          )}
        </li>
        <li>
          Type a code there. Each lets one device in.
          {v.code ? (
            <Code {...v.code} />
          ) : (
            <Key
              disabled={busy}
              onClick={() => {
                run(() => post('/api/remote/code'));
              }}
            >
              Show a code
            </Key>
          )}
        </li>
      </ol>
      <p className="quiet">
        Windows may ask whether Flight-Studio may use the network. Allow private networks only.
      </p>
    </>
  );
}

function Code({ text, until }: { text: string; until: number }) {
  const now = useNow();
  return (
    <>
      {/* Read out once, digit by digit; the counter beside it would be read out every second. */}
      <span className="only-spoken" role="status">
        The code is {[...text].join(' ')}
      </span>
      <span aria-hidden="true">
        <strong className="code time">{text}</strong>{' '}
        <span className="quiet">
          valid for <span className="time">{clock((until - now) / 1000)}</span>
        </span>
      </span>
    </>
  );
}

/** The key that was pressed is gone. The safe one is in its place, and takes the focus. */
const focusLast = (row: HTMLElement | null) => {
  row?.querySelector<HTMLElement>('button:last-child')?.focus();
};

function Devices({
  list,
  on,
  busy,
  run,
}: {
  list: readonly Device[];
  on: boolean;
  busy: boolean;
  run: Run;
}) {
  const [before] = useState(() => new Set(list.map((d) => d.id)));
  const [asked, setAsked] = useState<string | null>(null);
  const [gone, setGone] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const added = list.findLast((d) => !before.has(d.id));
  if (!on && !list.length && !gone) return null;
  return (
    <div className="stack">
      <h3 ref={title} tabIndex={-1}>
        Paired devices
      </h3>
      <p className="only-spoken" role="status">
        {gone ? `${gone} is removed` : added ? `${added.name} is paired` : ''}
      </p>
      {list.length === 0 ? (
        <p className="quiet">None. Nothing but this PC can use the app.</p>
      ) : (
        !on && <p className="quiet">They can’t reach the app until you turn this on again.</p>
      )}
      <ul className="devices">
        {list.map((d) => (
          <li key={d.id}>
            <div className="grow">
              <strong>{d.name}</strong>
              <span className="quiet">
                {asked === d.id
                  ? 'Remove it? It is signed out at once, and needs a new code to come back.'
                  : `Paired ${paired(d.at)}`}
              </span>
            </div>
            {asked === d.id ? (
              <div className="row" ref={focusLast}>
                <Key
                  look="main"
                  disabled={busy}
                  aria-label={`Remove ${d.name}, for good`}
                  onClick={() => {
                    run(
                      () => call('DELETE', `/api/remote/${d.id}`),
                      () => {
                        setAsked(null);
                        setGone(d.name);
                        title.current?.focus();
                      },
                    );
                  }}
                >
                  Remove
                </Key>
                <Key
                  onClick={() => {
                    setAsked(null);
                    title.current?.focus();
                  }}
                >
                  Keep
                </Key>
              </div>
            ) : (
              <Key
                icon="trash"
                aria-label={`Remove ${d.name}, paired ${paired(d.at)}`}
                onClick={() => {
                  setGone('');
                  setAsked(d.id);
                }}
              >
                Remove
              </Key>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
