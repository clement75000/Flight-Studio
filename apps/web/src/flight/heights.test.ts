import { expect, it } from 'vitest';
import { heightsOf } from './heights';

it('knows the height between two readings, and lies low where there are none', () => {
  const h = heightsOf([
    { seg: 'a', t: 0, alt: 200 },
    { seg: 'a', t: 100, alt: 10_200 },
  ]);
  expect(h.at('a', 50)).toBe(0.5);
  expect(h.at('a', 500)).toBe(1);
  expect(h.at('title', 3)).toBe(0);
  expect(h.over('a', 0, 100, 3)).toEqual([0, 0.5, 1]);
});
it('keeps a flight that never left the ground flat', () => {
  const h = heightsOf([
    { seg: 'a', t: 0, alt: 160 },
    { seg: 'a', t: 10, alt: 175 },
  ]);
  expect(h.at('a', 10)).toBeLessThan(0.1);
  expect(heightsOf([]).at('a', 1)).toBe(0);
});
