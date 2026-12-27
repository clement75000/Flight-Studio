import type { Period, PlanLimit, UsageTotal, UsageBar, UsageReport } from '@flight-studio/core';
import { dollars, minutes } from '../shared/format';

export const PERIOD: Record<Period, string> = {
  today: 'Today',
  week: 'Last 7 days',
  month: 'Last 30 days',
  all: 'All time',
};
export const money = (n: number): string => (n > 0 && n < 0.01 ? 'under $0.01' : dollars(n));
export const count = (n: number): string => n.toLocaleString('en-US');
export const short = (n: number): string =>
  n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const requests = (n: number): string => `${count(n)} ${n === 1 ? 'request' : 'requests'}`;
export const inWords = (t: UsageTotal): string =>
  `${money(t.cost)}, ${short(t.tokens)} tokens, ${requests(t.requests)}`;
export const barName = (b: UsageBar, step: UsageReport['step']): string =>
  new Date(b.at).toLocaleDateString(
    undefined,
    step === 'day' ? { day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' },
  );
export const moment = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const DAY_MS = 24 * 3600_000;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** A time to come, as it is said: "at 5:09 PM, in 1 h 56 min", "Monday, 10:46 PM". */
export function soon(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((midnight(at) - midnight(now)) / DAY_MS);
  const s = (at - now) / 1000;
  const left = at - now < DAY_MS ? `, in ${s < 90 ? '1 min' : minutes(s)}` : '';
  if (days < 0 || days > 6) return moment(at);
  if (days === 0) return `at ${time}${left}`;
  const day =
    days === 1 ? 'tomorrow' : new Date(at).toLocaleDateString(undefined, { weekday: 'long' });
  return `${day}, ${time}${left}`;
}

const LIMIT: Record<string, string | undefined> = {
  five_hour: '5-hour limit',
  seven_day: 'Weekly limit',
  seven_day_opus: 'Weekly limit for Opus',
  seven_day_sonnet: 'Weekly limit for Sonnet',
  seven_day_overage_included: 'Weekly limit, extra usage included',
  overage: 'Extra usage',
};
export const limitName = (kind: string): string =>
  LIMIT[kind] ?? `Another limit (${kind.replaceAll('_', ' ')})`;
const ORDER = Object.keys(LIMIT);
const place = (l: PlanLimit) => (ORDER.indexOf(l.kind) + ORDER.length + 1) % (ORDER.length + 1);
export const inOrder = (list: readonly PlanLimit[]): PlanLimit[] =>
  [...list].sort((a, b) => place(a) - place(b));

/**
 * What is known of a limit now: how full it is, if that is known, and the rest in a sentence. After its reset, or a
 * day later, the number says little: that is told.
 */
export function limitText(
  l: PlanLimit,
  now: number,
): { used: number | null; full: string; text: string } {
  if (l.resets !== null && l.resets <= now)
    return { used: null, full: '', text: `Not known since it started over, ${moment(l.resets)}` };
  const reached = l.status === 'rejected' && l.kind !== 'overage';
  const said = [
    l.kind === 'overage' && l.used === null ? overage(l.status) : '',
    l.used === null && reached ? 'Limit reached' : '',
    l.used === null && !reached && l.kind !== 'overage' ? 'Claude Code did not say how full' : '',
    l.resets === null ? '' : `Starts over ${soon(l.resets, now)}`,
    now - l.at > DAY_MS ? 'This may have changed since' : '',
  ].filter(Boolean);
  return {
    used: l.used,
    full:
      l.used === null ? '' : `${reached ? 'Limit reached, ' : ''}${Math.round(l.used * 100)}% used`,
    text: said.join('. '),
  };
}
const overage = (status: string | null): string =>
  status === 'using'
    ? 'In use now, and billed on top of your plan'
    : status === 'rejected'
      ? 'Off, or used up'
      : status?.startsWith('allowed')
        ? 'Available, not in use'
        : 'Claude Code did not say';

/** Whether a limit of the plan is close, so that the closed tab with the limits says so. */
export const nearlyFull = (limits: UsageReport['limits'], now: number): boolean =>
  limits.some((l) => l.used !== null && l.used >= 0.8 && (l.resets === null || l.resets > now));
