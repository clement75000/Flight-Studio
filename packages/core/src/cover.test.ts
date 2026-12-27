import { describe, expect, it } from 'vitest';
import { coverOf, outlineOf } from './cover';
import type { ShotRow, TakeEvidence } from './moments';

const take = (step: string, duration: number, shots: Partial<ShotRow>[] = []): TakeEvidence => ({
  mark: { step, startMs: 1000, gameStartMs: 1000 },
  duration,
  samples: [],
  shots: shots.map((s) => ({ t0: 0, t1: 10, what: 'Camera', ...s })),
  inputs: [],
  pilotMarks: [],
  freezes: [],
  speech: [],
});

describe('the outline of a flight', () => {
  const p = (seg: string, t: number, alt: number) => ({ seg, t, alt });
  it('goes from the ground to the top and back, over every take', () => {
    const o = outlineOf(
      [
        { seg: 'a', seconds: 100 },
        { seg: 'b', seconds: 100 },
      ],
      [p('a', 0, 200), p('a', 50, 200), p('a', 100, 10_200), p('b', 50, 10_200), p('b', 100, 200)],
    );
    expect(o).toHaveLength(120);
    expect(o[0]).toBe(0);
    expect(o[70]).toBe(1);
    expect(o[45]).toBeCloseTo(0.5, 1);
    expect(o.at(-1)).toBeLessThan(0.1);
  });
  it('keeps the last height through footage without data', () => {
    const o = outlineOf(
      [
        { seg: 'title', seconds: 10 },
        { seg: 'a', seconds: 90 },
      ],
      [p('a', 0, 0), p('a', 45, 5000)],
    );
    expect(o[3]).toBe(0);
    expect(o.at(-1)).toBe(1);
  });
  it('is empty when there is nothing to draw', () => {
    expect(outlineOf([], [])).toEqual([]);
    const taxi = [p('a', 0, 160), p('a', 90, 175)];
    expect(outlineOf([{ seg: 'a', seconds: 90 }], taxi)).toEqual([]);
  });
});

describe('the picture that stands for a flight', () => {
  const shots = [
    { t0: 10, t1: 20, what: 'Wingman', alt: 160 },
    { t0: 100, t1: 120, what: 'Side arc', alt: 13_000 },
    { t0: 200, t1: 220, what: 'Engine', alt: 13_000 },
    { t0: 300, t1: 320, what: 'High orbit', alt: 13_000 },
    { t0: 400, t1: 420, what: 'Wingman', alt: 13_000, kind: 'view' },
  ];
  it('shows the whole aircraft with the land in sight', () => {
    expect(coverOf([take('a', 900, shots)], [])).toEqual({ seg: 'a', at: 110 });
  });
  it('is rather one the film has', () => {
    expect(coverOf([take('a', 900, shots)], [{ seg: 'a', in: 300, out: 320 }])).toEqual({
      seg: 'a',
      at: 310,
    });
  });
  it('comes from the longest take when no shot is known', () => {
    expect(coverOf([take('a', 5), take('b', 100)], [])).toEqual({ seg: 'b', at: 40 });
    expect(coverOf([], [])).toBeNull();
  });
});
