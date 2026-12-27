import { useMutation, useQuery } from '@tanstack/react-query';
import type { ChartFoxView } from '@flight-studio/core';
import { call, keys, post, queries } from '../shared/api';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { FoxCredit } from '../flight/FoxCharts';

/** The user's ChartFox account. They sign in on ChartFox's own page: the app never sees a password. */
export function ChartFoxPanel() {
  const { data: v, error } = useQuery({
    queryKey: keys.chartFox,
    queryFn: () => call<ChartFoxView>('GET', '/api/chartfox'),
    // The user is signing in, in another tab.
    refetchInterval: (q) => (q.state.data?.state === 'waiting' ? 1500 : false),
  });
  const act = useMutation({
    mutationFn: (what: 'connect' | 'disconnect') =>
      what === 'connect'
        ? post<ChartFoxView>('/api/chartfox/connect')
        : call<ChartFoxView>('DELETE', '/api/chartfox'),
    onSettled: () => queries.invalidateQueries(),
  });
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
              'Sign in on the page that opened in your browser. It waits for five minutes.'}
            {v.state === 'unable' && 'This version of Flight-Studio can’t sign in to ChartFox.'}
          </p>
          {v.problem && <Trouble>{v.problem}</Trouble>}
          {act.error && <Trouble>{errorText(act.error)}</Trouble>}
          <div className="row">
            {v.state === 'off' && (
              <Key
                icon="plug"
                disabled={act.isPending}
                onClick={() => {
                  act.mutate('connect');
                }}
              >
                Connect ChartFox
              </Key>
            )}
            {v.state === 'waiting' && (
              <>
                <a className="key" href={v.address} target="_blank" rel="noreferrer">
                  Open the page again
                </a>
                <Key
                  look="quiet"
                  disabled={act.isPending}
                  onClick={() => {
                    act.mutate('disconnect');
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
                  act.mutate('disconnect');
                }}
              >
                Disconnect
              </Key>
            )}
          </div>
          {v.state === 'on' && (
            <p className="quiet">
              Disconnecting deletes its charts and the sign-in from this PC. The charts in your
              flights stay.
            </p>
          )}
          {v.state !== 'unable' && <FoxCredit />}
        </>
      )}
    </Panel>
  );
}
