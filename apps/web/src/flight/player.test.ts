import { expect, it } from 'vitest';
import { layout, type Cut } from '@flight-studio/core';
import { clipAt } from './player';

const cut: Cut = {
  intro: { seg: 'a', in: 0, out: 10, title: 'Out' },
  clips: [
    { id: 'c1', seg: 'a', in: 50, out: 51.5 },
    { id: 'c2', seg: 'a', in: 20, out: 40 },
  ],
  outro: { seg: 'a', in: 60, out: 70, title: 'Home' },
};

it('means a clip the film leaves out only while that one is chosen', () => {
  const placed = layout(cut, { a: [50.7] });
  const gone = placed.find((p) => p.id === 'c1')!;
  expect(gone.parts).toEqual([]);
  expect(clipAt(placed, gone.from)?.id).toBe('c2');
  expect(clipAt(placed, gone.from, 'c1')?.id).toBe('c1');
  expect(clipAt(placed, gone.from + 3, 'c1')?.id).toBe('c2');
  // A clip that plays is never held on to: the picture says which it is.
  expect(clipAt(placed, 2, 'c2')?.id).toBe('intro');
});
