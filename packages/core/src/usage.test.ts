import { expect, it } from 'vitest';
import {
  kindOf,
  limitsIn,
  modelName,
  monthCost,
  spentRowSchema,
  usageReport,
  usualCosts,
  type Source,
  type SpentRow,
} from './usage';

const now = new Date(2026, 11, 25, 15, 0).getTime();
const at = (day: number, hour = 12, month = 11) => new Date(2026, month, day, hour).getTime();
const row = (o: Partial<SpentRow>): SpentRow => ({
  what: 'Critic',
  model: 'claude-opus-5-5',
  tokens: 100,
  cost: 1,
  at: at(25),
  split: { in: 10, out: 20, read: 30, write: 40 },
  ...o,
});
const { split: _split, ...old } = row({ at: at(19), tokens: 700, what: 'Shot plan' });
const sources: Source[] = [
  { flight: null, title: 'The next flight', rows: [old] },
  {
    flight: 'a',
    title: 'A',
    rows: [
      row({ what: 'First cut', at: at(1), cost: 2 }),
      row({ what: 'First cut, corrected', at: at(1, 13), cost: 3 }),
      row({ what: 'First cut', at: at(25, 0), cost: 1 }),
      row({ what: 'First cut', at: at(25, 0), model: 'claude-haiku-4-5-20251001', cost: 0.5 }),
    ],
  },
  { flight: 'b', title: 'B', rows: [row({ at: at(3, 12, 5) })] },
];

it('adds up a period by day, flight, kind and model', () => {
  const today = usageReport(sources, 'today', now);
  expect(today.total).toEqual({
    requests: 1,
    tokens: 200,
    cost: 1.5,
    split: { in: 20, out: 40, read: 60, write: 80 },
    unsplit: 0,
  });
  // The whole day by the hour, with the hours to come.
  expect([today.step, today.bars.length]).toEqual(['hour', 24]);
  expect(today.bars.flatMap((b, hour) => (b.requests ? [hour] : []))).toEqual([0]);
  expect(today.models.map((m) => [m.name, m.requests, m.cost])).toEqual([
    ['Opus 5.5', 1, 1],
    ['Haiku 4.5', 1, 0.5],
  ]);

  // Today and the six days before it; the old line has only a total, and says so.
  const week = usageReport(sources, 'week', now);
  expect(week.bars.map((b) => b.requests)).toEqual([1, 0, 0, 0, 0, 0, 1]);
  expect(week.total).toMatchObject({ requests: 2, tokens: 900, unsplit: 700 });
  expect(week.requests.map((r) => r.what)).toEqual(['First cut', 'Shot plan']);
  expect(week.flights.map((f) => [f.key, f.name])).toEqual([
    ['a', 'A'],
    ['', 'The next flight'],
  ]);

  const month = usageReport(sources, 'month', now);
  expect([month.step, month.bars.length]).toEqual(['day', 30]);
  expect(month.kinds[0]).toMatchObject({ name: 'First cut', requests: 3, cost: 6.5 });

  const all = usageReport(sources, 'all', now);
  expect([all.step, all.bars.length]).toEqual(['month', 7]); // June to December
  expect(all.bars.reduce((a, b) => a + b.requests, 0)).toBe(all.total.requests);
  expect(usageReport([], 'all', now)).toMatchObject({ total: { requests: 0 }, bars: [{}] });
});

it('looks at one flight, kind or model, and still tells what else could be chosen', () => {
  const only = usageReport(sources, 'month', now, { flight: 'a', model: 'claude-opus-5-5' });
  // The other model's part of a request is left out.
  expect(only.total).toMatchObject({ requests: 3, cost: 6 });
  expect(only.title).toBe('A');
  expect(only.flights.map((f) => f.key)).toEqual(['a', '']);
  expect(only.models.map((m) => m.name)).toEqual(['Opus 5.5', 'Haiku 4.5']);
  expect(only.kinds.map((k) => k.name)).toEqual(['First cut']);
  expect(usageReport(sources, 'month', now, { flight: '' })).toMatchObject({
    title: 'The next flight',
    total: { requests: 1, tokens: 700 },
  });
  // The axis of all time stays, whatever is chosen.
  expect(usageReport(sources, 'all', now, { kind: 'Shot plan' }).bars).toHaveLength(7);
  expect(usageReport(sources, 'all', now, { flight: 'gone' })).toMatchObject({
    title: null,
    total: { requests: 0 },
  });
});

it('compares with as long a time before, up to the same hour', () => {
  const b: Source = {
    flight: 'b',
    title: 'B',
    rows: [
      row({ at: at(25), cost: 1 }),
      row({ at: at(18, 14), cost: 2 }), // a week before, an hour earlier than now
      row({ at: at(18, 16), cost: 4 }), // the same day, but later than now
      row({ at: at(11, 23), cost: 8 }), // too long ago
    ],
  };
  const week = usageReport([b], 'week', now);
  expect(week.total.cost).toBe(1);
  expect(week.before?.total).toMatchObject({ requests: 1, cost: 2 });
  expect(week.before?.bars.map((x) => x.cost)).toEqual([0, 0, 0, 0, 0, 0, 2]);
  expect(usageReport([b], 'today', now).before).toBeNull();
  expect(usageReport([b], 'all', now).before).toBeNull();
  const quarter = usageReport([b], 'quarter', now);
  expect([quarter.step, quarter.bars.length]).toEqual(['day', 90]);
});

it('lists the newest or the costliest first', () => {
  const costs = (sort: 'newest' | 'costliest') =>
    usageReport(sources, 'month', now, { flight: 'a' }, sort).requests.map((r) => r.cost);
  expect(costs('newest')).toEqual([1.5, 3, 2]);
  expect(costs('costliest')).toEqual([3, 2, 1.5]);
});

it('counts the calendar month', () => {
  expect(monthCost(sources, now)).toBe(7.5);
});

it('tells what a kind usually costs, corrections included', () => {
  const costs = (...list: number[]): Source => ({
    flight: 'c',
    title: 'C',
    rows: list.map((cost, i) => row({ cost, at: at(1 + i) })),
  });
  expect(usualCosts(sources)['First cut']).toEqual({ cost: (5 + 1.5) / 2, times: 2 });
  expect(usualCosts([costs(9, 1, 2)])).toEqual({ Critic: { cost: 2, times: 3 } });
  // Only the last nine: what it cost with another model long ago says little.
  expect(usualCosts([costs(50, 50, 50, 1, 1, 1, 1, 1, 1, 1)])['Critic']).toEqual({
    cost: 1,
    times: 9,
  });
  expect(usualCosts([])).toEqual({});
});

it('reads old, odd and new lines', () => {
  expect(spentRowSchema.parse(old).split).toBeUndefined();
  expect(spentRowSchema.parse({ ...old, split: { in: 'x' } }).split).toBeUndefined();
  expect(spentRowSchema.safeParse({ ...old, at: 0 }).success).toBe(false);
  expect(kindOf('First cut, corrected')).toBe('First cut');
  expect(['claude-opus-5-5', 'claude-sonnet-5', 'claude-test', 'other'].map(modelName)).toEqual([
    'Opus 5.5',
    'Sonnet 5',
    'claude-test',
    'other',
  ]);
});

it('reads the plan’s limits, and nothing from a shape it does not know', () => {
  const event = (rate_limit_info: unknown) => ({ type: 'rate_limit_event', rate_limit_info });
  const soon = 1_800_000_000;
  expect(
    limitsIn(
      event({
        status: 'allowed',
        rateLimitType: 'five_hour',
        resetsAt: soon,
        overageStatus: 'allowed',
        isUsingOverage: true,
        unifiedWindows: {
          five_hour: { status: 'rejected', utilization: 1.02, resetsAt: soon },
          new_one: { utilization: 'much' },
          odd: 7,
        },
      }),
      5,
    ),
  ).toEqual([
    { kind: 'overage', status: 'using', used: null, resets: null, at: 5 },
    { kind: 'five_hour', status: 'rejected', used: 1.02, resets: soon * 1000, at: 5 },
    { kind: 'new_one', status: null, used: null, resets: null, at: 5 },
  ]);
  for (const x of [null, 'text', { type: 'result' }, event(null), event([]), event({}), event(4)])
    expect(limitsIn(x, 5)).toEqual([]);
  expect(limitsIn(event({ rateLimitType: 'seven_day', unifiedWindows: [1] }), 5)).toEqual([
    { kind: 'seven_day', status: null, used: null, resets: null, at: 5 },
  ]);
});
