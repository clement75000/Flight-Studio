import type { Period, PlanLimit, UsageTotal, UsageBar, UsageReport } from '@flight-studio/core';
import { dollars } from '../shared/format';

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

const OLD_MS = 24 * 3600_000;
/** What is known of a limit now. After its reset, or a day later, the number says little: that is told. */
export function limitText(l: PlanLimit, now: number): { used: number | null; text: string } {
  if (l.resets !== null && l.resets <= now)
    return { used: null, text: `Not known since it started over, ${moment(l.resets)}` };
  const resets = l.resets === null ? '' : `, starts over ${moment(l.resets)}`;
  const old = now - l.at > OLD_MS ? '. This may have changed since' : '';
  if (l.kind === 'overage' && l.used === null) {
    const state =
      l.status === 'using'
        ? 'In use now'
        : l.status === 'rejected'
          ? 'Off, or used up'
          : l.status?.startsWith('allowed')
            ? 'Available, not in use'
            : 'Claude Code did not say';
    return { used: null, text: `${state}${resets}${old}` };
  }
  const reached = l.status === 'rejected' ? 'Limit reached' : '';
  const used = l.used === null ? '' : `${Math.round(l.used * 100)}% used`;
  const both = [reached, used].filter(Boolean).join(', ');
  return { used: l.used, text: `${both || 'Claude Code did not say how full'}${resets}${old}` };
}
