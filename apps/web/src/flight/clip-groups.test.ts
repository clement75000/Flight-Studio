import { describe, expect, it } from 'vitest';
import { layout, type Cut } from '@flight-studio/core';
import { byPhase, pictured, scrollFor } from './clip-groups';

const clip = (id: string, phase?: string) => ({
  id,
  seg: 'a',
  in: 0,
  out: 10,
  ...(phase ? { phase } : {}),
});
const groups = (clips: Cut['clips']) =>
  byPhase(
    layout(
      {
        intro: { seg: 'a', in: 0, out: 5, title: 'Lisbon' },
        clips,
        outro: { seg: 'a', in: 0, out: 5, title: 'The end' },
      },
      {},
    ),
  ).map((g) => [g.phase, g.clips.map((c) => c.id)]);

describe('the clips by phase', () => {
  it('puts each clip under the phase that began last', () => {
    expect(groups([clip('c1', 'Taxi'), clip('c2'), clip('c3', 'Climb')])).toEqual([
      ['', ['intro']],
      ['Taxi', ['c1', 'c2']],
      ['Climb', ['c3']],
      ['', ['outro']],
    ]);
  });
  it('says a phase once when it is given twice in a row', () => {
    expect(groups([clip('c1', 'Taxi'), clip('c2', 'Taxi')])).toEqual([
      ['', ['intro']],
      ['Taxi', ['c1', 'c2']],
      ['', ['outro']],
    ]);
  });
  it('keeps the ending apart, also in a cut without phases', () => {
    expect(groups([clip('c1')])).toEqual([
      ['', ['intro', 'c1']],
      ['', ['outro']],
    ]);
  });
});

describe('scrolling to a row', () => {
  const view = { top: 100, height: 200 };
  it('stays where it is when the row is in sight', () => {
    expect(scrollFor({ top: 150, height: 48 }, view, 32)).toBe(100);
  });
  it('shows a row that was not in sight with those around it', () => {
    expect(scrollFor({ top: 110, height: 48 }, { top: 100, height: 210 }, 32)).toBe(40);
    expect(scrollFor({ top: 600, height: 48 }, { top: 100, height: 210 }, 32)).toBe(530);
    expect(scrollFor({ top: 0, height: 48 }, view, 32)).toBe(0);
  });
  it('keeps the phase off the row in a low list', () => {
    expect(scrollFor({ top: 400, height: 48 }, { top: 0, height: 81 }, 32)).toBe(368);
  });
});

describe('the picture of a clip', () => {
  const takes = [{ seg: 'a', thumbs: { every: 15, count: 10 } }];
  const placed = (from: number, to: number, speed = 1) => ({
    id: 'c1',
    from: 0,
    to: (to - from) / speed,
    clip: { id: 'c1', seg: 'a', in: from, out: to, speed },
    parts: [
      { seg: 'a', in: from, out: to, from: 0, to: (to - from) / speed, lead: 0, black: false },
    ],
  });
  it('is a frame of the clip itself, the nearest to its middle', () => {
    expect(pictured(placed(20, 32), takes)).toEqual({ seg: 'a', t: 30 });
    expect(pictured(placed(10, 60), takes)).toEqual({ seg: 'a', t: 30 });
    expect(pictured(placed(20, 100, 4), takes)).toEqual({ seg: 'a', t: 60 });
  });
  it('is none when no frame lies in the clip, or the sheet ends before it', () => {
    expect(pictured(placed(16, 29), takes)).toBeNull();
    expect(pictured(placed(140, 160), takes)).toBeNull();
    expect(pictured(placed(20, 32), [{ seg: 'a', thumbs: null }])).toBeNull();
  });
});
