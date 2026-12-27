import { expect, it } from 'vitest';
import { skyline, topOf, withRoom } from './sky';

const words = (h: readonly number[]) => h.slice(0, Math.floor(h.length * 0.18));

it('draws the heights as the top edge of a picture', () => {
  expect(topOf(1)).toBe(0);
  expect(topOf(0, 0.3)).toBe(70);
  expect(skyline([0, 1], 0.5)).toBe('polygon(0.00% 50%, 100.00% 0%, 100% 100%, 0% 100%)');
  expect(skyline([])).toBe('none');
});
it('leaves a flight that starts on the ground as it is', () => {
  const taxi = Array.from({ length: 120 }, (_, i) => (i < 36 ? 0 : i < 60 ? (i - 36) / 24 : 1));
  const h = withRoom(taxi);
  expect(h[60]).toBeCloseTo(1, 1);
  expect(h[42]).toBeCloseTo(0.25, 1);
});
it.each([
  ['in the air from the first second', Array.from({ length: 120 }, () => 1)],
  ['of which nothing is known', []],
  ['that climbs at once', Array.from({ length: 120 }, (_, i) => i / 119)],
])('makes room for the words over a flight %s', (_, outline) => {
  const h = withRoom(outline);
  expect(Math.max(...words(h))).toBeLessThanOrEqual(0.06);
  expect(Math.max(...h)).toBeGreaterThan(0.95);
});
