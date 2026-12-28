import { describe, expect, it } from 'vitest';
import { layout, type Cut } from '@flight-studio/core';
import { clipAt, mixAt, through } from './player';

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

describe('from one picture to the next', () => {
  it('counts a dissolve from its start to its end, and nothing outside it', () => {
    expect(through(0.25, -0.125)).toBeCloseTo(0.25);
    expect(through(0.25, 0)).toBe(0.5);
    expect(through(0.25, 0.3)).toBeNull();
    // A hard cut has none.
    expect(through(0, 0)).toBeNull();
  });
  const piece = (from: number, to: number, set = {}) => ({
    ...{ seg: 'a', in: from, out: to, from, to, lead: 0.25, black: false, speed: 1 },
    ...set,
  });
  const whole = { seen: 1, under: false };
  it('dissolves between footage only while it plays', () => {
    const list = [piece(0, 10, { lead: 0 }), piece(10, 20)];
    const [a, b] = [list[0]!, list[1]!];
    // The same sum on both sides of the middle, where the two videos change places.
    expect(mixAt(a, b, list, 9.999, true).seen).toBeCloseTo(0.5, 1);
    expect(mixAt(b, null, list, 10.001, true).seen).toBeCloseTo(0.5, 1);
    expect(mixAt(a, b, list, 9.9, true).under).toBe(true);
    expect(mixAt(a, b, list, 9.9, false)).toEqual(whole);
    expect(mixAt(a, b, list, 5, true)).toEqual(whole);
  });
  it('goes through black while it plays, and not into a page as if that were footage', () => {
    const dark = [piece(0, 10, { lead: 0 }), piece(10, 20, { lead: 0.4, black: true })];
    expect(mixAt(dark[0]!, dark[1]!, dark, 10, true).seen).toBeCloseTo(0);
    expect(mixAt(dark[0]!, dark[1]!, dark, 9.8, true).seen).toBeCloseTo(0.5);
    expect(mixAt(dark[1]!, null, dark, 10.2, true).seen).toBeCloseTo(0.5);
    // Chosen, a clip is seen, not the dark before it.
    expect(mixAt(dark[1]!, null, dark, 10, false)).toEqual(whole);
    const page = [piece(0, 10, { lead: 0 }), piece(10, 18, { seg: '' })];
    expect(mixAt(page[0]!, page[1]!, page, 9.9, true)).toEqual(whole);
  });
});
