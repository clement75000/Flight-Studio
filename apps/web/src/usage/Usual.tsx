import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { MonthUse, UsualCosts } from '@flight-studio/core';
import { call, keys } from '../shared/api';
import { Trouble } from '../shared/ui';
import { money } from './words';

/** Tells that the month's amount is passed. Nothing is ever stopped by it. */
export const MonthWarning = ({ month }: { month: MonthUse }) =>
  month.warnAt !== null && month.cost >= month.warnAt ? (
    <Trouble>
      This month’s requests come to {money(month.cost)}, and you asked to be told at{' '}
      {money(month.warnAt)}. Nothing is blocked.
    </Trouble>
  ) : null;

/** What a request usually costs here: the middle of the last times. Before the first, `first` is said, if given. */
export function Usual({
  of,
  first,
}: {
  of: readonly { kind: string; name?: string }[];
  first?: string;
}) {
  const { data } = useQuery({
    queryKey: [...keys.usage, 'usual'],
    queryFn: () => call<UsualCosts>('GET', '/api/usage/usual'),
  });
  if (!data) return null;
  const known = of.flatMap(({ kind, name }) => {
    const u = data.kinds[kind];
    return u ? [{ ...u, name }] : [];
  });
  const over = data.month.warnAt !== null && data.month.cost >= data.month.warnAt;
  if (!known.length && !over && !first) return null;
  return (
    <p className="quiet">
      {!known.length && first && `${first} `}
      {known.map((u, i) => (
        <span key={i}>
          {u.name && `${u.name}: `}
          {u.times > 1 ? (u.name ? 'usually' : 'Usually') : u.name ? 'last time' : 'Last time'}{' '}
          {money(u.cost)}.{' '}
        </span>
      ))}
      {over && <Link to="/usage">You are past your amount for this month</Link>}
    </p>
  );
}
