import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type KeyboardEvent } from 'react';
import type { ChartFoxView } from '@flight-studio/core';
import { call, keys, post, queries, useOnPc } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { FoxCredit } from '../flight/FoxCharts';
import { Words } from '../flight/Words';

const connect = () => post<ChartFoxView>('/api/chartfox/connect');
const disconnect = () => call<ChartFoxView>('DELETE', '/api/chartfox');
const forget = () => call<ChartFoxView>('DELETE', '/api/chartfox/client');
type Run = (what: () => Promise<ChartFoxView>, then?: () => void) => void;

/**
 * The user's ChartFox account. They enter a client ID once, with its secret if it has one, and sign in on ChartFox's
 * own page: the app never sees a password. On a paired device they also bring the answer back, as ChartFox can only
 * send it to the PC's own browser.
 */
export function ChartFoxPanel() {
  const { data: v, error } = useQuery({
    queryKey: keys.chartFox,
    queryFn: () => call<ChartFoxView>('GET', '/api/chartfox'),
    // The user is signing in, in another tab.
    refetchInterval: (q) => (q.state.data?.state === 'waiting' ? 1500 : false),
  });
  const onPc = useOnPc();
  const [changing, setChanging] = useState(false);
  const act = useMutation({
    mutationFn: (what: () => Promise<ChartFoxView>) => what(),
    onSuccess: (next) => {
      queries.setQueryData(keys.chartFox, next);
    },
    onSettled: () => queries.invalidateQueries(),
  });
  const run: Run = (what, then) => {
    act.mutate(what, { onSuccess: () => then?.() });
  };
  const asks = v?.state === 'no-client' || (v?.state === 'off' && changing);
  return (
    <Panel icon="chart" title="ChartFox" id="chartfox">
      {!v && error && <Trouble>{errorText(error)}</Trouble>}
      {v && (
        <>
          <p className="quiet">
            Shows ChartFox’s charts of your flights beside the official ones, for looking at. With
            it, the official charts are found faster and Claude has less to search.
          </p>
          <p role="status">
            {v.state === 'on' && (
              <strong className="wrap">Connected{v.name && ` as ${v.name}`}</strong>
            )}
            {v.state === 'waiting' &&
              'Sign in on ChartFox’s page within five minutes. If it shows an error, cancel and check the client ID and its return address.'}
            {v.state === 'no-client' && 'Enter a ChartFox client ID to connect.'}
            {v.state === 'off' &&
              v.ownClient &&
              `Your client ID ${v.ownSecret ? 'and secret are' : 'is'} saved on ${onPc ? 'this' : 'the'} PC.`}
          </p>
          {v.problem && <Trouble>{v.problem}</Trouble>}
          {act.error && <Trouble>{errorText(act.error)}</Trouble>}
          {asks && (
            <ClientId
              returnsTo={v.returnsTo}
              busy={act.isPending}
              run={run}
              {...(v.state === 'off' && {
                onClose: () => {
                  act.reset();
                  setChanging(false);
                },
              })}
            />
          )}
          {v.state === 'waiting' && !onPc && v.address && (
            <BringBack v={v} busy={act.isPending} run={run} />
          )}
          <div className="row">
            {v.state === 'off' && !changing && (
              <>
                <Key
                  icon="plug"
                  disabled={act.isPending}
                  onClick={() => {
                    run(connect);
                  }}
                >
                  Connect ChartFox
                </Key>
                <Key
                  look="quiet"
                  disabled={act.isPending}
                  onClick={() => {
                    act.reset();
                    setChanging(true);
                  }}
                >
                  {v.ownClient ? 'Change the client ID' : 'Use your own client ID'}
                </Key>
                {v.ownClient && (
                  <Key
                    look="quiet"
                    disabled={act.isPending}
                    onClick={() => {
                      run(forget);
                    }}
                  >
                    Remove the client ID{v.ownSecret && ' and secret'}
                  </Key>
                )}
              </>
            )}
            {v.state === 'waiting' && (
              <>
                {onPc && v.address && (
                  <a className="key" href={v.address} target="_blank" rel="noreferrer">
                    Open ChartFox’s page
                  </a>
                )}
                <Key
                  look="quiet"
                  disabled={act.isPending}
                  onClick={() => {
                    run(disconnect);
                  }}
                >
                  Cancel
                </Key>
              </>
            )}
            {v.state === 'on' && (
              <Key
                disabled={act.isPending}
                onClick={() => {
                  run(disconnect);
                }}
              >
                Disconnect
              </Key>
            )}
          </div>
          {v.state === 'on' && (
            <p className="quiet">
              Disconnecting deletes its charts and the sign-in from the PC. The charts in your
              flights stay{v.ownClient && ', and so does your client ID'}.
            </p>
          )}
          <FoxCredit />
        </>
      )}
    </Panel>
  );
}

/** Signing in on another device, where the last page can't open: its address is the answer. */
function BringBack({ v, busy, run }: { v: ChartFoxView; busy: boolean; run: Run }) {
  const [address, setAddress] = useState('');
  const ready = address.trim() !== '' && !busy;
  const send = () => {
    if (ready) run(() => post<ChartFoxView>('/api/chartfox/answer', { address }));
  };
  return (
    <ol className="let-in">
      <li>
        Sign in and allow Flight-Studio there.
        <div>
          <a className="key" href={v.address} target="_blank" rel="noreferrer">
            Open ChartFox’s page
          </a>
        </div>
      </li>
      <li>
        At the end, the browser says that it can’t open a page. That is expected on this device.
        Copy the whole address of that page.
        <span className="quiet wrap">It begins with {v.returnsTo}</span>
      </li>
      <li>
        <div>
          <Field label="Paste the address here">
            <input
              value={address}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setAddress(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                send();
              }}
            />
          </Field>
          <Key icon="check" disabled={!ready} onClick={send}>
            Finish signing in
          </Key>
        </div>
      </li>
    </ol>
  );
}

/** Where the client ID and its secret are entered. They are saved by themselves, not with the settings around them. */
function ClientId({
  returnsTo,
  busy,
  run,
  onClose,
}: {
  returnsTo: string;
  busy: boolean;
  run: Run;
  onClose?: () => void;
}) {
  const onPc = useOnPc();
  const [client, setClient] = useState('');
  const [secret, setSecret] = useState('');
  const ready = client.trim() !== '' && !busy;
  const save = () => {
    if (ready)
      run(
        () => call<ChartFoxView>('PUT', '/api/chartfox/client', { client, secret }),
        () => {
          setClient('');
          setSecret('');
          onClose?.();
        },
      );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    // The form around it would save the settings.
    e.preventDefault();
    save();
  };
  return (
    <>
      <Field
        label="ChartFox client ID"
        hint={`From your own application at ChartFox. You enter it once. Windows encrypts it on the PC. Your ChartFox password is never asked for here.${onPc ? '' : ' This page isn’t encrypted, so save only on a network you trust.'}`}
      >
        <input
          value={client}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => {
            setClient(e.target.value);
          }}
          onKeyDown={onKeyDown}
        />
      </Field>
      <Field
        label="ChartFox client secret (optional)"
        hint="Leave this empty if ChartFox gave you none. It is encrypted too, and never shown again."
      >
        <input
          type="password"
          value={secret}
          autoComplete="off"
          onChange={(e) => {
            setSecret(e.target.value);
          }}
          onKeyDown={onKeyDown}
        />
      </Field>
      <div className="stack">
        <p className="quiet">Your application at ChartFox must have this return address:</p>
        <Words words={[returnsTo]} />
      </div>
      <div className="row">
        <Key icon="check" disabled={!ready} onClick={save}>
          Save the client ID
        </Key>
        {onClose && (
          <Key look="quiet" disabled={busy} onClick={onClose}>
            Cancel
          </Key>
        )}
      </div>
    </>
  );
}
