import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CHART_NAMES, type ChartFoxView, type Viewing } from '@flight-studio/core';
import { call, flightUrl, keys, useOnPc } from '../shared/api';
import { errorText, Panel, Trouble } from '../shared/ui';
import { Icon } from '../shared/Icon';

/** The credit ChartFox asks for, wherever something of its is shown. */
export const FoxCredit = () => (
  <p className="quiet">
    <a href="https://chartfox.org" target="_blank" rel="noreferrer">
      Chart data powered by ChartFox
    </a>
  </p>
);

/** The same charts on ChartFox, to compare. They are for looking at: the film never gets them. */
export function FoxCharts({ id }: { id: string }) {
  const onPc = useOnPc();
  const fox = useQuery({
    queryKey: keys.chartFox,
    queryFn: () => call<ChartFoxView>('GET', '/api/chartfox'),
  }).data;
  const { data, error, isFetching } = useQuery({
    queryKey: keys.viewing(id),
    queryFn: () => call<Viewing>('GET', `${flightUrl(id)}/chartfox`),
    enabled: fox?.state === 'on',
  });
  if (!fox || fox.state === 'unable') return null;
  if (fox.state !== 'on')
    return onPc ? (
      <Panel icon="chart" title="ChartFox">
        <p className="quiet">
          With a ChartFox account you can look at its charts of your flight here, and the official
          ones are found faster.
        </p>
        <Link className="key" to="/settings#chartfox">
          <Icon name="settings" />
          Connect it in Settings
        </Link>
      </Panel>
    ) : null;
  return (
    <Panel icon="chart" title="On ChartFox">
      {error && <Trouble>{errorText(error)}</Trouble>}
      {!data && isFetching && <p className="quiet">Asking ChartFox.</p>}
      {data?.charts.length === 0 && (
        <p className="quiet">
          No chart there matches what was flown. Fill in the airports, runways and routes above.
        </p>
      )}
      {data && data.charts.length > 0 && (
        <>
          <p className="quiet">For looking at only. The film shows the official charts.</p>
          <ul className="fox-charts">
            {data.charts.map((c) => (
              <li key={`${c.kind}-${c.id}`}>
                <a
                  href={`/api/chartfox/chart/${encodeURIComponent(c.id)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <strong className="wrap">{c.name}</strong>
                  <span className="quiet">
                    {c.icao}, {CHART_NAMES[c.kind]}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      <FoxCredit />
    </Panel>
  );
}
