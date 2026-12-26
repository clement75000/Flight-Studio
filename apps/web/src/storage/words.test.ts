import { expect, it } from 'vitest';
import type { Sizes } from '@flight-studio/core';
import { bySize, cardSize, partsOf, some, space } from './words';

const none = { own: 0, shared: 0 };
const sizes = (s: Partial<Sizes>): Sizes => ({
  recordings: none,
  editing: none,
  films: none,
  other: none,
  freeable: 0,
  ...s,
});

it('says what takes no extra space, and leaves out what is not there', () => {
  const linked = sizes({ recordings: { own: 0, shared: 9.3e9 }, other: { own: 2000, shared: 0 } });
  expect(partsOf(linked)).toEqual([
    { name: 'Recordings', text: '9.3 GB shared with the original, no extra space' },
    { name: 'Other', text: 'under 1 MB' },
  ]);
  expect(cardSize(linked)).toBe('No extra space');
  expect(cardSize(sizes({ recordings: { own: 5e9, shared: 0 } }))).toBe('5.0 GB');
  expect(partsOf(sizes({ recordings: { own: 1e9, shared: 2e9 } }))[0]?.text).toBe(
    '1.0 GB, and 2.0 GB shared with the original, no extra space',
  );
});
it('puts what takes most first, and the newest first while sizes are not known', () => {
  const f = (id: string, at: number, own: number | null) => ({
    id,
    title: id,
    at,
    freed: 0,
    sizes: own === null ? null : sizes({ recordings: { own, shared: 0 } }),
  });
  const ids = (l: ReturnType<typeof f>[]) => bySize(l).map((x) => x.id);
  expect(ids([f('small', 3, 1e9), f('big', 1, 9e9), f('none', 2, 0)])).toEqual([
    'big',
    'small',
    'none',
  ]);
  expect(ids([f('old', 1, null), f('new', 2, null)])).toEqual(['new', 'old']);
});
it('keeps lists and sizes short', () => {
  expect([0, 5, 2.4e6].map(space)).toEqual(['nothing', 'under 1 MB', '2 MB']);
  expect([['a'], ['a', 'b'], ['a', 'b', 'c', 'd']].map(some)).toEqual([
    'a',
    'a and b',
    'a, b and 2 more',
  ]);
});
