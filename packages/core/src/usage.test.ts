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
  expect(today.bars).toHaveLength(1);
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
