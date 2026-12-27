import { expect, it } from 'vitest';
import { marks, named } from './scale';

it('marks an axis with round numbers that hold the highest bar', () => {
  expect(marks(3.1, false)).toEqual([0, 1, 2, 3, 4]);
  expect(marks(20, false)).toEqual([0, 5, 10, 15, 20]);
  expect(marks(3, true)).toEqual([0, 1, 2, 3]);
  expect(marks(1, true)).toEqual([0, 1]);
  expect(marks(0, false)).toEqual([0, 1]);
  for (const most of [0.0004, 0.07, 0.3, 1.1, 9.9, 101, 2_730_806]) {
    const m = marks(most, false);
    expect(m.at(-1)).toBeGreaterThanOrEqual(most * (1 - 1e-9));
    expect(m.length).toBeLessThanOrEqual(5);
  }
});

it('names a few bars, the newest always', () => {
  expect(named(30, 'day')).toEqual([5, 11, 17, 23, 29]);
  expect(named(7, 'day')).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(named(90, 'day').at(-1)).toBe(89);
  expect(named(14, 'month').length).toBeLessThanOrEqual(5);
  expect(named(24, 'hour')).toEqual([0, 6, 12, 18]);
  expect(named(1, 'month')).toEqual([0]);
});
