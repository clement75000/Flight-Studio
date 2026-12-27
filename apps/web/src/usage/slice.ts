import { useSearchParams } from 'react-router';
import { PERIODS, SORTS, type Period, type UsageOnly, type UsageSort } from '@flight-studio/core';

export const MEASURES = ['cost', 'tokens', 'requests'] as const;
export type Measure = (typeof MEASURES)[number];
/** What the page shows of all that was used. It is in the address: a reload, back and a link keep it. */
export interface Slice extends UsageOnly {
  readonly period: Period;
  readonly by: Measure;
  readonly sort: UsageSort;
}
const FIRST = { period: 'month', by: 'cost', sort: 'newest' } as const;
const NAMES = ['period', 'by', 'sort', 'flight', 'kind', 'model'] as const;

export function readSlice(params: URLSearchParams): Slice {
  const one = <T extends string>(name: string, of: readonly T[], first: T): T =>
    of.find((x) => x === params.get(name)) ?? first;
  return {
    period: one('period', PERIODS, FIRST.period),
    by: one('by', MEASURES, FIRST.by),
    sort: one('sort', SORTS, FIRST.sort),
    flight: params.get('flight') ?? undefined,
    kind: params.get('kind') ?? undefined,
    model: params.get('model') ?? undefined,
  };
}
/** The address with a change made; what is as at first is left out of it. */
export function writeSlice(params: URLSearchParams, change: Partial<Slice>): URLSearchParams {
  const now = new URLSearchParams(params);
  const next = { ...readSlice(params), ...change };
  for (const name of NAMES) {
    const value = next[name];
    if (value === undefined || value === (FIRST as Partial<Slice>)[name]) now.delete(name);
    else now.set(name, value);
  }
  return now;
}
/** What the server is asked. An empty flight is the next one, so it is sent too. */
export const asked = ({ by: _by, ...slice }: Slice): string =>
  new URLSearchParams(
    Object.entries(slice).filter((e): e is [string, string] => e[1] !== undefined),
  ).toString();

export function useSlice(): [Slice, (change: Partial<Slice>) => void] {
  const [params, setParams] = useSearchParams();
  return [
    readSlice(params),
    (change) => {
      setParams((was) => writeSlice(was, change), { replace: true });
    },
  ];
}
