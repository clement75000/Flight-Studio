import { useMutation, useQuery } from '@tanstack/react-query';
import type { RemoteView } from '@flight-studio/core';
import { call, post, queries, useNow } from '../shared/api';
import { clock, day } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';

const KEY = ['remote'];

/** Lets a laptop, phone or tablet on this network use the app. */
export function RemotePanel() {
  const now = useNow();
  const { data: v } = useQuery({
    queryKey: KEY,
    queryFn: () => call<RemoteView>('GET', '/api/remote'),
    refetchInterval: 3000, // a device may pair at any moment
  });
  const run = useMutation({
    mutationFn: (what: () => Promise<unknown>) => what(),
    onSettled: () => queries.invalidateQueries(),
  });
  if (!v) return null;
  const [address, ...others] = v.addresses;
  return (
    <Panel
      title="Remote access"
      aside={
        <Key
          disabled={run.isPending}
          onClick={() => {
            run.mutate(() => call('PUT', '/api/settings', { remote: !v.on }));
          }}
        >
          {v.on ? 'Turn off' : 'Turn on'}
        </Key>
      }
    >
      {v.on ? (
        <>
          <p>
            On the same network, open{' '}
            <strong className="wrap">{address ?? 'no address found'}</strong>
          </p>
          {others.length > 0 && <p className="quiet">If that fails, try {others.join(' or ')}.</p>}
          <p className="quiet">
            Windows may ask whether Flight-Studio may use the network. Allow private networks only.
          </p>
          {v.code ? (
            <p role="status">
              Code <strong className="code time">{v.code.text}</strong>{' '}
              <span className="quiet">
                for one device, valid for{' '}
                <span className="time">{clock((v.code.until - now) / 1000)}</span>
              </span>
            </p>
          ) : (
            <Key
              look="main"
              onClick={() => {
                run.mutate(() => post('/api/remote/code'));
              }}
            >
              Show a code
            </Key>
          )}
        </>
      ) : (
        <p className="quiet">
          Opens the whole app on your laptop, phone or tablet, on your own network. Only devices you
          pair can use it. The page isn’t encrypted, so turn it on only on a network you trust.
        </p>
      )}
      {v.devices.length > 0 && (
        <ul className="devices">
          {v.devices.map((d) => (
            <li key={d.id}>
              <span className="grow">
                {d.name} <span className="quiet">paired {day(d.at)}</span>
              </span>
              <Key
                aria-label={`Remove ${d.name}`}
                onClick={() => {
                  run.mutate(() => call('DELETE', `/api/remote/${d.id}`));
                }}
              >
                Remove
              </Key>
            </li>
          ))}
        </ul>
      )}
      {(v.problem || run.error) && <Trouble>{v.problem || errorText(run.error)}</Trouble>}
    </Panel>
  );
}
