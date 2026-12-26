import { describe, expect, it } from 'vitest';
import { layout, type Cut, type FlightView } from '@flight-studio/core';
import { nameIn } from './names';
import { dropAt, keepInSight, moveEdge, moves, times } from './ruler';

const cut = (): Cut => ({
  intro: { seg: 'a', in: 10, out: 16, title: 'Lisbon' },
  clips: [
    { id: 'c1', seg: 'a', in: 0, out: 10, title: 'Taxi' },
    { id: 'c2', seg: 'a', in: 20, out: 40 },
    { id: 'c3', seg: 'a', in: 50, out: 60 },
  ],
  outro: { seg: 'a', in: 90, out: 95, title: 'The end' },
});

describe('the ruler', () => {
  it('writes times that never touch, whatever the length and the zoom', () => {
    for (const total of [4, 60, 240, 1174, 7200])
      for (const zoom of [1, 2, 16]) {
        const pps = (328 / total) * zoom;
        const all = times(total, pps);
        expect(all[0]).toBe(0);
        for (const [i, t] of all.entries())
          if (i) expect((t - all[i - 1]!) * pps).toBeGreaterThanOrEqual(64);
        expect(all.at(-1)! * pps).toBeLessThanOrEqual(total * pps);
      }
  });
  it('uses round steps', () => {
    expect(times(240, 4).slice(0, 3)).toEqual([0, 30, 60]);
  });
});

describe('what is in sight', () => {
  it('leaves the timeline where it is while the place is on it', () => {
    expect(keepInSight(500, 300, 1000)).toBe(300);
    expect(keepInSight(0, 0, 1000)).toBe(0);
  });
  it('turns the page when it runs out, and goes back', () => {
    expect(keepInSight(1290, 300, 1000)).toBe(1040);
    expect(keepInSight(100, 300, 1000)).toBe(0);
  });
});

describe('dropping a clip', () => {
  const placed = layout(cut());
  // The film dips to black after the opening and before the ending, and dissolves between: 6 s in is 5.6.
  const ends = placed.map((x) => x.to);
  it('takes the nearest cut, never before the opening or after the ending', () => {
    expect(ends[0]).toBeCloseTo(5.6, 1);
    expect(dropAt(placed, -50)).toEqual({ after: 'intro', at: ends[0] });
    expect(dropAt(placed, 14)).toEqual({ after: 'c1', at: ends[1] });
    expect(dropAt(placed, 999)).toEqual({ after: 'c3', at: ends[3] });
  });
  it('knows when it stays where it is', () => {
    expect(moves(cut(), 'c1', 'intro')).toBe(false);
    expect(moves(cut(), 'c2', 'c1')).toBe(false);
    expect(moves(cut(), 'c2', 'c2')).toBe(false);
    expect(moves(cut(), 'c2', 'intro')).toBe(true);
  });
});

describe('moving an edge', () => {
  it('works for a clip, the opening and the ending, as far as each goes', () => {
    expect(moveEdge(cut(), 'c1', 'out', 99, 60).clips[0]?.out).toBe(60);
    expect(moveEdge(cut(), 'intro', 'in', 99).intro.in).toBe(15);
    expect(moveEdge(cut(), 'outro', 'out', 200, 100).outro.out).toBe(100);
    expect(moveEdge(cut(), 'outro', 'in', -4).outro.in).toBe(0);
  });
});

it('names a clip without words by its number, as Claude does', () => {
  const v = { moments: [] } as unknown as FlightView;
  expect(['intro', 'c1', 'c2', 'outro'].map((id) => nameIn(v, cut(), id))).toEqual([
    'Opening',
    'Taxi',
    'Clip 2',
    'Ending',
  ]);
});
