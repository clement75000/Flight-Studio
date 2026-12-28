import { describe, expect, it } from 'vitest';
import {
  applyOp,
  asFilmed,
  changedByHand,
  changesFilm,
  checkCut,
  filmSeconds,
  flownBetween,
  layout,
  MADE,
  openerOf,
  phasesOf,
  screenSeconds,
  segmentsOf,
  shotTrouble,
  shownAt,
  titleLines,
  withIds,
  type Cut,
  type Sample,
} from './index';

const place = { lat: 32.7, lon: -16.8, code: 'LPMA', sub: '' };
const shot = (at: number, length = 4, seg = 'a') => ({ seg, in: at, out: at + length });
const screen = { from: place, to: { ...place, lat: 28 }, shots: [shot(100), shot(200), shot(300)] };
const plain = withIds({
  intro: { seg: 'a', in: 0, out: 8, title: 'Madeira – Tenerife' },
  clips: [
    { seg: 'a', in: 10, out: 30, phase: 'Taxi' },
    { seg: 'a', in: 40, out: 60, phase: 'Climb' },
    { seg: 'a', in: 60, out: 70 },
  ],
  outro: { seg: 'a', in: 80, out: 90, title: 'Home' },
});
const cut: Cut = {
  ...plain,
  intro: { ...plain.intro, screen },
  outro: { ...plain.outro, screen: { shots: [shot(400, 6), shot(500, 8, 'b')] } },
};

describe('an opening of several shots and a page', () => {
  it('lasts as long as the script makes it', () => {
    // 12 s of shots less two dissolves, then the page, 8.3 s, dissolved in.
    expect(screenSeconds(cut, 'intro')).toBeCloseTo(12 - 1 - 0.5 + 8.3, 5);
    expect(screenSeconds(cut, 'outro')).toBeCloseTo(13.5, 5);
    expect(filmSeconds(cut) - filmSeconds(plain)).toBeCloseTo(18.8 - 8 + (13.5 - 10), 1);
  });
  it('shows each shot, then the page, and leaves no gap', () => {
    const [intro] = layout(cut);
    const parts = intro!.parts;
    expect(parts.map((x) => x.seg)).toEqual(['a', 'a', 'a', '']);
    parts.slice(1).forEach((x, i) => {
      expect(x.from).toBeCloseTo(parts[i]!.to, 5);
    });
    expect(shownAt(intro!, 1)?.at).toBeCloseTo(101, 1);
    expect(shownAt(intro!, 5)?.at).toBeCloseTo(201.5, 1);
    expect(shownAt(intro!, 15)).toBeNull();
    // What an edit is about is still the opening of the cut.
    expect(intro!.clip).toMatchObject({ title: 'Madeira – Tenerife', screen });
    expect(shownAt(layout(cut).at(-1)!, filmSeconds(cut) - 1)?.seg).toBe('b');
  });
  it('becomes one finished segment for the edit engine, no longer than it is', () => {
    const filmed = asFilmed(cut, { intro: 18.7 });
    expect(filmed.intro).toEqual({
      ...{ seg: MADE.intro, in: 0, out: 18.7, title: 'Madeira – Tenerife' },
      ...{ recap: false, drawn: true },
    });
    expect(filmed.outro.out).toBe(13.5);
    expect(asFilmed(plain)).toEqual(plain);
  });
  it('is one plain shot when it can’t be read', () => {
    for (const bad of [
      { shots: [shot(1)] },
      { ...screen, shots: [] },
      { ...screen, shots: [{ ...shot(1), seg: '../x' }] },
    ]) {
      const odd = { ...cut, intro: { ...cut.intro, screen: bad } };
      expect(openerOf(odd)).toBeNull();
      expect(layout(odd)[0]!.parts).toHaveLength(1);
    }
  });
  it('names the footage it needs', () => {
    expect([...segmentsOf(cut).keys()]).toEqual(['a', 'b']);
  });
});

describe('the rules', () => {
  const takes = { a: 1000, b: 1000 };
  it('look at its shots, not at the one that stands in for them', () => {
    expect(checkCut(cut, takes, [])).toEqual([]);
    const beyond = { ...cut, intro: { ...cut.intro, out: 5000 } };
    expect(checkCut(beyond, takes, [])).toEqual([]);
    const wrong = {
      ...cut,
      intro: { ...cut.intro, screen: { ...screen, shots: [shot(999), shot(5, 1.1), shot(1, 0)] } },
    };
    expect(checkCut(wrong, takes, []).map((p) => p.text)).toEqual([
      'Intro, shot 1: it runs past the end of the take (1000 s)',
      'Intro, shot 2: it is too short for its dissolves',
      'Intro, shot 3: it is shorter than a second',
    ]);
  });
  it('don’t count it for a shot the pilot set up', () => {
    const best = [{ id: 'a@0', seg: 'a', t0: 0, t1: 8, title: 'Low pass' }];
    expect(checkCut(plain, takes, best)).toEqual([]);
    expect(checkCut(cut, takes, best)).toHaveLength(1);
  });
  it('want one camera in each shot', () => {
    expect(shotTrouble(screen.shots, { a: [100, 202, 304] }, 'Opening')).toEqual([
      'Opening, shot 2 (a 200-204): the camera changes at 202.0. Keep it within one camera.',
    ]);
  });
});

it('is changed as a whole by a proposal, and edges do nothing to it', () => {
  const change = (set: object, on = cut) =>
    applyOp(on, { op: 'change', clip: 'intro', set, why: '' });
  const other = [shot(700)];
  expect(openerOf(change({ shots: other }))).toEqual({ ...screen, shots: other });
  expect(changesFilm(cut, { op: 'change', clip: 'intro', set: { in: 3 }, why: '' })).toBe(false);
  expect(change({ title: 'Out' }).intro).toMatchObject({ title: 'Out', screen });
  // One plain shot has none to replace, and a clip in between never gets any.
  expect(change({ shots: other }, plain).intro).toEqual(plain.intro);
  const clip = applyOp(cut, { op: 'change', clip: 'c1', set: { shots: other }, why: '' }).clips[0];
  expect(clip).not.toHaveProperty('shots');
  expect(changedByHand(cut, change({ shots: other }))).toEqual([
    'Chose other shots for the opening',
  ]);
});

it('puts the title on two lines', () => {
  expect(titleLines('Tenerife South – Agadir')).toEqual(['TENERIFE SOUTH TO', 'AGADIR']);
  expect(titleLines('Madeira to Tenerife')).toEqual(['MADEIRA TO', 'TENERIFE']);
  expect(titleLines('A long way home tonight')).toEqual(['A LONG WAY', 'HOME TONIGHT']);
  expect(titleLines('Madeira')).toEqual(['MADEIRA', '']);
  expect(titleLines(' Madeira→Tenerife ')).toEqual(['MADEIRA TO', 'TENERIFE']);
  // One that only begins or ends like a route is not one.
  expect(titleLines('To Madeira')).toEqual(['TO', 'MADEIRA']);
  expect(titleLines('')).toEqual(['', '']);
});

it('counts the parts of a flight as the film does', () => {
  expect(phasesOf(cut)).toEqual(['Taxi', 'Climb']);
  expect(phasesOf({ ...cut, phases: ['Gate', 'Taxi', 'Climb'] })).toHaveLength(3);
});

describe('from where to where', () => {
  const at = (lat: number, lon: number, onGround: boolean) => ({ lat, lon, onGround }) as Sample;
  it('is where the wheels left the ground and came back to it', () => {
    // Before the flight the simulator may be anywhere.
    const way = [at(0, 0, true), at(28, -16, true), at(29, -12, false), at(30, -9, true)];
    expect(flownBetween(way)).toEqual({ from: { lat: 28, lon: -16 }, to: { lat: 30, lon: -9 } });
  });
  it('is nothing to draw for a part of a flight, or a round trip', () => {
    expect(flownBetween([])).toBeNull();
    expect(flownBetween([at(28, -16, true)])).toBeNull();
    expect(flownBetween([at(28, -16, true), at(29, -12, false)])).toBeNull();
    expect(flownBetween([at(29, -12, false), at(30, -9, true)])).toBeNull();
    expect(flownBetween([at(28, 9, true), at(28.5, 9, false), at(28.01, 9, true)])).toBeNull();
    // Over the date line it is short, and still a way.
    const pacific = [at(-17, 179.8, true), at(-17, 180, false), at(-17, -179.8, true)];
    expect(flownBetween(pacific)).not.toBeNull();
  });
});
