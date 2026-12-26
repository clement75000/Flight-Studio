import { describe, expect, it } from 'vitest';
import { filmSeconds, layout, takeTime, withIds, type Cut, type Placed } from './index';

type Row = { in: number; out: number; seg?: string; [key: string]: unknown };
const film = (rows: Row[], more: Record<string, unknown> = {}): Cut =>
  withIds({
    intro: { seg: 'open', in: 0, out: 10, title: 'Out' },
    clips: rows.map((r) => ({ seg: 'a', ...r })),
    outro: { seg: 'close', in: 0, out: 10, title: 'Home' },
    ...more,
  });
/** Rounded to a tenth; the engine works in whole frames. */
const at = (list: Placed[]) => list.map((p) => [p.id, +p.from.toFixed(1), +p.to.toFixed(1)]);
const shown = (p: Placed | undefined) =>
  p?.parts.map((x) => [+x.in.toFixed(1), +x.out.toFixed(1)]) ?? [];

describe('the length of the film', () => {
  it('counts a dissolve between clips and a dip to black around the titles', () => {
    const cut = film([
      { in: 0, out: 10 },
      { in: 20, out: 30 },
    ]);
    // 40 s of clips, less 0.8 + 0.5 + 0.8.
    expect(filmSeconds(cut)).toBeCloseTo(37.9, 1);
    expect(at(layout(cut))).toEqual([
      ['intro', 0, 9.6],
      ['c1', 9.6, 18.9],
      ['c2', 18.9, 28.3],
      ['outro', 28.3, 37.9],
    ]);
  });
  it('dips to black when the phase changes, not when it is said again', () => {
    const two = (phase: string) =>
      film([
        { in: 0, out: 10, phase: 'Climb' },
        { in: 20, out: 30, phase },
      ]);
    expect(filmSeconds(two('Climb')) - filmSeconds(two('Cruise'))).toBeCloseTo(0.3, 5);
  });
  it('loses nothing where one clip goes straight on from the other', () => {
    const whole = film([{ in: 0, out: 20 }]);
    const halves = film([
      { in: 0, out: 10 },
      { in: 10, out: 20 },
    ]);
    expect(filmSeconds(halves)).toBeCloseTo(filmSeconds(whole), 5);
    // Unless the camera changes just there, or the speed does.
    expect(filmSeconds(halves, { a: [10] })).toBeCloseTo(filmSeconds(whole) - 0.5, 1);
    const fast = film([
      { in: 0, out: 10 },
      { in: 10, out: 20, speed: 2 },
    ]);
    expect(filmSeconds(fast)).toBeCloseTo(filmSeconds(whole) - 5.5, 1);
  });
  it('dissolves at a camera change and leaves out shots under a second', () => {
    const cut = film([{ in: 0, out: 20 }]);
    const camera = { a: [8, 8.6, 15] };
    expect(shown(layout(cut, camera)[1])).toEqual([
      [0.4, 7.7],
      [8.8, 14.7],
      [15.2, 19.6],
    ]);
    // The short shot, three frames before a camera change, two dissolves and two dips.
    expect(filmSeconds(cut, camera)).toBeCloseTo(40 - 0.6 - 0.1 - 1 - 1.6, 1);
  });
  it('leaves out a clip that has only short shots', () => {
    const cut = film([
      { in: 0, out: 10 },
      { in: 20, out: 21.5 },
      { in: 30, out: 40 },
    ]);
    const list = layout(cut, { a: [20.7] });
    expect(list[2]).toMatchObject({ id: 'c2', parts: [], from: list[1]?.to, to: list[3]?.from });
    expect(takeTime(list[2]!, 12)).toBe(20);
  });
  it('keeps the longest shot of the opening, or all of one with its titles in the picture', () => {
    const camera = { open: [3] };
    expect(shown(layout(film([{ in: 0, out: 10 }]), camera)[0])).toEqual([[3, 9.6]]);
    const drawn = film([{ in: 0, out: 10 }], {
      intro: { seg: 'open', in: 0, out: 10, title: 'Out', drawn: true },
    });
    expect(shown(layout(drawn, camera)[0])).toEqual([[0, 9.6]]);
  });
  it('follows the timing and the corrections in the edit list', () => {
    const rows = [
      { in: 0, out: 10 },
      { in: 20, out: 30 },
    ];
    expect(filmSeconds(film(rows, { transition: 1, phaseTransition: 2 }))).toBeCloseTo(35, 1);
    const cuts = { a: { skip: [5], add: [25] } };
    expect(layout(film(rows, { cuts }), { a: [5.02] }).map((p) => p.parts.length)).toEqual([
      1, 1, 2, 1,
    ]);
    // A damaged setting counts as none.
    expect(filmSeconds(film(rows, { transition: 'slow', cuts: { a: 3 } }))).toBeCloseTo(37.9, 1);
    expect(filmSeconds(film(rows, { cuts: 'none' }))).toBeCloseTo(37.9, 1);
  });
  it('takes at most two fifths of a short clip for a dissolve', () => {
    const cut = film([
      { in: 0, out: 10 },
      { in: 20, out: 21 },
      { in: 30, out: 40 },
    ]);
    // Clips of 1 s: 12 frames each side instead of 15.
    expect(filmSeconds(cut)).toBeCloseTo(41 - 1.6 - 0.8, 1);
  });
  it('finds the footage at a moment of the film', () => {
    const cut = film([{ in: 100, out: 110, phase: 'Taxi', speed: 2 }]);
    const clip = layout(cut)[1]!;
    expect(takeTime(clip, clip.from)).toBeCloseTo(100.8, 1);
    expect(takeTime(clip, clip.from + 1) - takeTime(clip, clip.from)).toBeCloseTo(2, 5);
  });
});
