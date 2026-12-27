import { z } from 'zod';

/** What Claude used: read from each flight's spent.jsonl, added up by day, flight, kind and model. */
const count = z.number().nonnegative();
export const splitSchema = z.object({ in: count, out: count, read: count, write: count });
export type Split = z.infer<typeof splitSchema>;
/** One line of spent.jsonl: one model's part of one request. The first ones have no split. */
export const spentRowSchema = z.object({
  what: z.string(),
  model: z.string(),
  tokens: count,
  cost: count,
  // A time that can't be would make a chart of centuries.
  at: z.number().min(1.5e12).max(1e13),
  split: splitSchema.optional().catch(undefined),
});
export type SpentRow = z.infer<typeof spentRowSchema>;

export interface Source {
  /** Null before a flight has taken the shot plan. */
  readonly flight: string | null;
  readonly title: string;
  readonly rows: readonly SpentRow[];
}
export interface UsageTotal {
  readonly requests: number;
  readonly tokens: number;
  readonly cost: number;
  readonly split: Split;
  /** Tokens of old requests, known only as a total. */
  readonly unsplit: number;
}
export interface UsageRequest extends UsageTotal {
  readonly flight: string | null;
  readonly title: string;
  readonly what: string;
  readonly models: readonly string[];
  readonly at: number;
}
export interface UsageGroup extends UsageTotal {
  readonly key: string;
  readonly name: string;
}
export interface UsageBar extends UsageTotal {
  /** The start of the hour, the day or the month. */
  readonly at: number;
}

export const PERIODS = ['today', 'week', 'month', 'quarter', 'all'] as const;
export type Period = (typeof PERIODS)[number];
/** What to look at alone. A flight of '' is the next one. */
export interface UsageOnly {
  readonly flight?: string | undefined;
  readonly kind?: string | undefined;
  readonly model?: string | undefined;
}
export const SORTS = ['newest', 'costliest'] as const;
export type UsageSort = (typeof SORTS)[number];
export interface UsageReport {
  readonly period: Period;
  readonly sort: UsageSort;
  readonly total: UsageTotal;
  readonly step: 'hour' | 'day' | 'month';
  readonly bars: readonly UsageBar[];
  /**
   * The same length of time just before, up to the same hour: its bars stand in the same places. Null for all
   * time, and when nothing was asked then.
   */
  readonly before: { readonly total: UsageTotal; readonly bars: readonly UsageBar[] } | null;
  /** The title of the flight looked at alone. Null without one, and when it is gone. */
  readonly title: string | null;
  /** Each of the three lists is what could be chosen in it: it follows the other choices, not its own. */
  readonly flights: readonly UsageGroup[];
  readonly kinds: readonly UsageGroup[];
  readonly models: readonly UsageGroup[];
  /** In the order of `sort`, at most `LISTED`; `total.requests` counts them all. */
  readonly requests: readonly UsageRequest[];
  readonly limits: readonly PlanLimit[];
  readonly month: MonthUse;
}
/** This calendar month against the amount to warn at. It never stops a request. */
export interface MonthUse {
  readonly cost: number;
  readonly warnAt: number | null;
}
export interface UsualCost {
  readonly cost: number;
  readonly times: number;
}
export interface UsualCosts {
  readonly kinds: Readonly<Record<string, UsualCost>>;
  readonly month: MonthUse;
}

const LISTED = 200;
const DAYS_SHOWN = 92;
const USUAL_OF = 9;
const AGAIN = /, (corrected|continued)$/;
/** "First cut, corrected" is still a first cut, and "Charts, continued" the same search. */
export const kindOf = (what: string): string => what.replace(AGAIN, '');

export function totalOf(
  rows: readonly Omit<UsageTotal, 'requests'>[],
): Omit<UsageTotal, 'requests'> {
  const split = { in: 0, out: 0, read: 0, write: 0 };
  let [tokens, cost, unsplit] = [0, 0, 0];
  for (const r of rows) {
    tokens += r.tokens;
    cost += r.cost;
    unsplit += r.unsplit;
    split.in += r.split.in;
    split.out += r.split.out;
    split.read += r.split.read;
    split.write += r.split.write;
  }
  return { tokens, cost, split, unsplit };
}
const NONE: Split = { in: 0, out: 0, read: 0, write: 0 };
const part = (r: SpentRow) => ({
  tokens: r.tokens,
  cost: r.cost,
  split: r.split ?? NONE,
  unsplit: r.split ? 0 : r.tokens,
});
const sum = (requests: readonly UsageRequest[]): UsageTotal => ({
  requests: requests.length,
  ...totalOf(requests),
});

/** The rows of one request share their time. */
export function requestsOf(s: Source): UsageRequest[] {
  const by = new Map<string, SpentRow[]>();
  for (const r of s.rows) push(by, `${r.at} ${r.what}`, r);
  return [...by.values()].map((rows) => ({
    flight: s.flight,
    title: s.title,
    what: rows[0]?.what ?? '',
    at: rows[0]?.at ?? 0,
    models: [...new Set(rows.map((r) => r.model))],
    requests: 1,
    ...totalOf(rows.map(part)),
  }));
}
function push<K, T>(m: Map<K, T[]>, k: K, v: T): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

const dayOf = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
const monthOf = (at: number): number => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};
/** The same time of day, by the calendar, so a day with 23 or 25 hours is still one day. */
const shift = (at: number, days: number): number => {
  const d = new Date(at);
  return d.setDate(d.getDate() + days);
};
const daysLater = (at: number, n: number): number => dayOf(shift(dayOf(at), n));
const DAYS: Record<Period, number | null> = {
  today: 1,
  week: 7,
  month: 30,
  quarter: 90,
  all: null,
};

const HOUR = 3600_000;
type Step = UsageReport['step'];
const STEP: Record<Step, { place: (at: number) => number; next: (at: number) => number }> = {
  hour: { place: (at) => new Date(at).setMinutes(0, 0, 0), next: (at) => at + HOUR },
  day: { place: dayOf, next: (at) => daysLater(at, 1) },
  month: {
    place: monthOf,
    next: (at) => {
      const d = new Date(at);
      return new Date(d.getFullYear(), d.getMonth() + 1).getTime();
    },
  },
};
/** A bar for each step from `from` to `to`, also where nothing was asked. */
function barsOf(
  requests: readonly UsageRequest[],
  step: Step,
  from: number,
  to: number,
): UsageBar[] {
  const { place, next } = STEP[step];
  const by = new Map<number, UsageRequest[]>();
  for (const r of requests) push(by, place(r.at), r);
  const bars: UsageBar[] = [];
  for (let at = place(from); at <= to; at = next(at)) bars.push({ at, ...sum(by.get(at) ?? []) });
  return bars;
}

const costliest = (a: UsageTotal, b: UsageTotal) => b.cost - a.cost || b.tokens - a.tokens;
function groups(
  requests: readonly UsageRequest[],
  key: (r: UsageRequest) => string,
  name: (r: UsageRequest) => string,
): UsageGroup[] {
  const by = new Map<string, UsageRequest[]>();
  for (const r of requests) push(by, key(r), r);
  return [...by]
    .map(([k, list]) => ({ key: k, name: list[0] ? name(list[0]) : k, ...sum(list) }))
    .sort(costliest);
}

const all = (sources: readonly Source[]) => sources.flatMap(requestsOf);
export const monthCost = (sources: readonly Source[], now: number): number =>
  sources
    .flatMap((s) => s.rows)
    .filter((r) => r.at >= monthOf(now))
    .reduce((a, r) => a + r.cost, 0);

/** The rows between two times that fit the choices. Of a request with two models, one model's part stays. */
const rowsOf = (
  sources: readonly Source[],
  { flight, kind, model }: UsageOnly,
  from: number,
  to = Infinity,
): Source[] =>
  sources
    .filter((s) => flight === undefined || (s.flight ?? '') === flight)
    .map((s) => ({
      ...s,
      rows: s.rows.filter(
        (r) =>
          r.at >= from &&
          r.at <= to &&
          (kind === undefined || kindOf(r.what) === kind) &&
          (model === undefined || r.model === model),
      ),
    }));

export function usageReport(
  sources: readonly Source[],
  period: Period,
  now: number,
  only: UsageOnly = {},
  sort: UsageSort = 'newest',
): Omit<UsageReport, 'limits' | 'month'> {
  const days = DAYS[period];
  const start = days === null ? -Infinity : daysLater(now, 1 - days);
  const requests = all(rowsOf(sources, only, start)).sort((a, b) => b.at - a.at);
  // All time starts with the first request there is, whatever is chosen: the axis then stays as it is.
  const from =
    days === null ? sources.flatMap((s) => s.rows).reduce((a, r) => Math.min(a, r.at), now) : start;
  const step =
    period === 'today' ? 'hour' : from < daysLater(now, 1 - DAYS_SHOWN) ? 'month' : 'day';
  // A day is shown whole, with the hours to come.
  const end = step === 'hour' ? daysLater(now, 1) - 1 : now;

  const earlier =
    days === null ? [] : all(rowsOf(sources, only, shift(start, -days), shift(now, -days)));
  const before =
    days === null || earlier.length === 0
      ? null
      : {
          total: sum(earlier),
          bars: barsOf(earlier, step, shift(start, -days), shift(end, -days)),
        };

  // A request may use more than one model: it counts once under each, with that model's share.
  const models = new Map<string, SpentRow[]>();
  for (const s of rowsOf(sources, { ...only, model: undefined }, start))
    for (const r of s.rows) push(models, r.model, r);
  return {
    period,
    sort,
    total: sum(requests),
    step,
    bars: barsOf(requests, step, from, end),
    before,
    title:
      only.flight === undefined
        ? null
        : (sources.find((s) => (s.flight ?? '') === only.flight)?.title ?? null),
    flights: groups(
      all(rowsOf(sources, { ...only, flight: undefined }, start)),
      (r) => r.flight ?? '',
      (r) => r.title,
    ),
    kinds: groups(
      all(rowsOf(sources, { ...only, kind: undefined }, start)),
      (r) => kindOf(r.what),
      (r) => kindOf(r.what),
    ),
    models: [...models]
      .map(([key, rows]) => ({
        key,
        name: modelName(key),
        requests: rows.length,
        ...totalOf(rows.map(part)),
      }))
      .sort(costliest),
    requests: (sort === 'newest' ? requests : requests.toSorted(costliest)).slice(0, LISTED),
  };
}

/**
 * The middle cost of the last times each kind was asked. A first cut that had to be corrected is one ask:
 * its corrections are part of what it cost.
 */
export function usualCosts(sources: readonly Source[]): Record<string, UsualCost> {
  const asks: { kind: string; at: number; cost: number }[] = [];
  for (const s of sources) {
    const last = new Map<string, (typeof asks)[number]>();
    for (const r of requestsOf(s).sort((a, b) => a.at - b.at)) {
      const kind = kindOf(r.what);
      const before = AGAIN.test(r.what) ? last.get(kind) : undefined;
      if (before) before.cost += r.cost;
      else {
        const ask = { kind, at: r.at, cost: r.cost };
        last.set(kind, ask);
        asks.push(ask);
      }
    }
  }
  const by = new Map<string, number[]>();
  for (const a of asks.sort((x, y) => y.at - x.at)) push(by, a.kind, a.cost);
  return Object.fromEntries(
    [...by].map(([kind, list]) => {
      const recent = list.slice(0, USUAL_OF).sort((a, b) => a - b);
      const mid = recent.length >> 1;
      const [high = 0, low = high] = [recent[mid], recent[mid - 1]];
      return [kind, { cost: recent.length % 2 ? high : (high + low) / 2, times: recent.length }];
    }),
  );
}

/** "claude-opus-5-5" reads "Opus 5.5"; a name of another shape stays as it is. */
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[\w+\])?$/.exec(id);
  if (!m?.[1]) return id;
  return `${m[1].charAt(0).toUpperCase()}${m[1].slice(1)} ${m[2] ?? ''}${m[3] ? `.${m[3]}` : ''}`;
}

// How full the plan is -----------------------------------------------------------------------------
export const planLimitSchema = z.object({
  /** Claude Code's own name for it: `five_hour`, `seven_day`, `overage`, or one we don't know. */
  kind: z.string(),
  /** `allowed`, `allowed_warning`, `rejected`, `using` (extra usage pays now), or one we don't know. */
  status: z.string().nullable(),
  /** The part used, 1 is full and more is possible. Null when Claude Code did not say. */
  used: z.number().nullable(),
  resets: z.number().nullable(),
  /** When Claude Code said so. */
  at: z.number(),
});
export type PlanLimit = z.infer<typeof planLimitSchema>;

const said = {
  status: z.string().nullable().catch(null),
  // Seconds since 1970, as Claude Code writes them; anything else is not a time we can show.
  resetsAt: z.number().min(1e9).max(1e10).nullable().catch(null),
  utilization: z.number().min(0).max(10).nullable().catch(null),
};
const windowSchema = z.object(said);
const limitEventSchema = z.object({
  type: z.literal('rate_limit_event'),
  rate_limit_info: z.object({
    ...said,
    rateLimitType: z.string().nullable().catch(null),
    unifiedWindows: z.record(z.string(), z.unknown()).catch({}),
    overageStatus: z.string().nullable().catch(null),
    overageResetsAt: said.resetsAt,
    isUsingOverage: z.boolean().catch(false),
  }),
});

/** The limits told in one line of Claude Code's stream. Not one, or not readable: none. */
export function limitsIn(event: unknown, at: number): PlanLimit[] {
  const e = limitEventSchema.safeParse(event);
  if (!e.success) return [];
  const i = e.data.rate_limit_info;
  const found = new Map<string, PlanLimit>();
  const add = (kind: string, w: z.infer<typeof windowSchema>) =>
    found.set(kind, {
      kind,
      status: w.status,
      used: w.utilization,
      resets: w.resetsAt === null ? null : w.resetsAt * 1000,
      at,
    });
  if (i.overageStatus || i.isUsingOverage)
    add('overage', {
      status: i.isUsingOverage ? 'using' : i.overageStatus,
      resetsAt: i.overageResetsAt,
      utilization: null,
    });
  if (i.rateLimitType) add(i.rateLimitType, i);
  // Newer versions tell every window each time, and more exactly.
  for (const [kind, w] of Object.entries(i.unifiedWindows)) {
    const r = windowSchema.safeParse(w);
    if (r.success) add(kind, r.data);
  }
  return [...found.values()];
}
