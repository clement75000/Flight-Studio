import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { UsageReport } from '@flight-studio/core';
import { call, keys, useNow } from '../shared/api';
import { Icon } from '../shared/Icon';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { errorText, Key, Trouble } from '../shared/ui';
import { Chart } from './Chart';
import { Filters } from './Filters';
import { Limits } from './Limits';
import { Requests } from './Requests';
import { Breakdown, Tokens } from './Shares';
import { asked, useSlice, type Slice } from './slice';
import { MonthWarning } from './Usual';
import { inWords, nearlyFull, PERIOD } from './words';

export function UsagePage() {
  const [open, setOpen] = useTab(['used', 'requests', 'limits']);
  const now = useNow();
  const [slice, setSlice] = useSlice();
  const ask = asked(slice);
  const { data, error, isPlaceholderData, isFetching, refetch } = useQuery({
    queryKey: [...keys.usage, ask],
    queryFn: () => call<UsageReport>('GET', `/api/usage?${ask}`),
    placeholderData: keepPreviousData,
  });
  return (
    <main className="page">
      <h1>Usage</h1>
      {data && <MonthWarning month={data.month} />}
      <Tabs
        label="Usage"
        tabs={[
          { id: 'used', name: 'What was used', icon: 'bars' },
          { id: 'requests', name: 'Requests', icon: 'list' },
          {
            id: 'limits',
            icon: 'gauge',
            name: 'Limits',
            needs: data !== undefined && nearlyFull(data.limits, now) && 'nearly used up',
          },
        ]}
        open={open}
        onOpen={setOpen}
      />
      <p className="only-spoken" role="status">
        {data && !isPlaceholderData && `${PERIOD[data.period]}: ${inWords(data.total)}`}
      </p>
      {error && (
        <Trouble
          action={
            <Key icon="refresh" disabled={isFetching} onClick={() => void refetch()}>
              Try again
            </Key>
          }
        >
          {errorText(error)}
        </Trouble>
      )}
      {!data && !error && <p className="quiet">Adding up what Claude used</p>}
      {data && open === 'limits' && (
        <TabPanel id="limits">
          <Limits limits={data.limits} month={data.month} />
        </TabPanel>
      )}
      {data && open !== 'limits' && (
        <TabPanel key={open} id={open}>
          <Filters slice={slice} data={data} onChange={setSlice} />
          <div className="stack usage" aria-busy={isPlaceholderData}>
            {data.total.requests === 0 ? (
              <Nothing slice={slice} onChange={setSlice} />
            ) : open === 'requests' ? (
              <Requests
                key={ask}
                data={data}
                sort={slice.sort}
                onSort={(sort) => {
                  setSlice({ sort });
                }}
              />
            ) : (
              <Used data={data} slice={slice} onChange={setSlice} />
            )}
          </div>
          <div className="small-print quiet">
            <p>
              Costs are estimates at API prices. With a Claude subscription, this use counts against
              your plan, and only extra usage is billed.
            </p>
            <p>
              This counts the requests of the flights in your flights folder. A flight you delete
              takes its numbers with it. A request you stop is not counted: Claude Code tells what
              it used only at the end.
            </p>
          </div>
        </TabPanel>
      )}
    </main>
  );
}

interface Shown {
  slice: Slice;
  onChange: (change: Partial<Slice>) => void;
}
const Used = ({ data, slice, onChange }: Shown & { data: UsageReport }) => (
  <>
    <div className="two aside level">
      <Chart
        data={data}
        by={slice.by}
        onBy={(by) => {
          onChange({ by });
        }}
      />
      <Tokens total={data.total} />
    </div>
    <div className="cards breakdowns">
      {(
        [
          ['By flight', 'film', 'flight', data.flights],
          ['By kind', 'pen', 'kind', data.kinds],
          ['By model', 'chat', 'model', data.models],
        ] as const
      ).map(([title, icon, of, rows]) => (
        <Breakdown
          key={of}
          title={title}
          icon={icon}
          rows={rows}
          by={slice.by}
          chosen={slice[of]}
          onChoose={(key) => {
            onChange({ [of]: key });
          }}
        />
      ))}
    </div>
  </>
);

/** Nothing in this time, nothing that fits what was chosen, or nothing ever. */
function Nothing({ slice, onChange }: Shown) {
  const { period, flight, kind, model } = slice;
  const some = [flight, kind, model].some((x) => x !== undefined);
  return (
    <div className="empty">
      <h2>{PERIOD[period]}</h2>
      {some ? (
        <>
          <p>Nothing that was asked of Claude fits what you chose.</p>
          <Key
            onClick={() => {
              onChange({ flight: undefined, kind: undefined, model: undefined });
            }}
          >
            Show everything
          </Key>
        </>
      ) : period === 'all' ? (
        <>
          <p>Nothing was asked of Claude yet.</p>
          <p>
            What a flight asks of Claude is added up here: its cut, your notes, the critic and the
            words to post it with.
          </p>
          <Link className="key" to="/">
            <Icon name="film" />
            Go to your flights
          </Link>
        </>
      ) : (
        <>
          <p>Nothing was asked of Claude in this time.</p>
          <Key
            onClick={() => {
              onChange({ period: 'all' });
            }}
          >
            Show all time
          </Key>
        </>
      )}
    </div>
  );
}
