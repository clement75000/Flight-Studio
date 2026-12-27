import { describe, expect, it } from 'vitest';
import {
  askedFor,
  chartsSchema,
  clipWith,
  correct,
  flownSchema,
  chartSchema,
  drawingOf,
  isGround,
  isShown,
  shownFile,
  standOn,
  lacking,
  matchCharts,
  nothingFlown,
  placeCharts,
  stillOf,
  takeOff,
  undrawn,
  type Chart,
  type ChartKind,
  type Flown,
  type ListedChart,
} from './charts';
import { withIds, type Cut } from './edl';

const flown: Flown = flownSchema.parse({
  from: { icao: 'lpma', runway: '5', stand: '4' },
  to: { icao: 'GCTS', runway: '07' },
  sid: 'NIDUL 1W',
  star: 'ORTI1G',
  approach: 'ILS Z',
});
const chart = (kind: ChartKind, more: Partial<Chart> = {}): Chart => ({
  id: kind,
  kind,
  title: kind,
  source: '',
  page: '',
  by: 'found',
  of: askedFor(flown, kind),
  file: `assets/charts/${kind}.pdf`,
  picture: `assets/plain/${kind}.png`,
  drawn: isGround(kind) ? '' : `assets/${kind}.png`,
  stand: standOn(flown, kind),
  crop: '100:100:0:0',
  ...more,
});
const all = [
  chart('arrival-ground'),
  chart('approach'),
  chart('departure-ground'),
  chart('arrival'),
  chart('departure'),
];
const clip = (at: number, seconds: number, phase?: string, more: object = {}) => ({
  seg: 'a',
  in: at,
  out: at + seconds,
  ...(phase ? { phase } : {}),
  ...more,
});
const cutOf = (clips: ReturnType<typeof clip>[]): Cut =>
  withIds({
    intro: { seg: 'a', in: 0, out: 8, title: 'A' },
    clips,
    outro: { seg: 'a', in: 900, out: 908, title: 'B' },
  });
const gate = cutOf([
  clip(20, 9, 'Gate'),
  clip(40, 12, 'Taxi'),
  clip(60, 8),
  clip(100, 30, 'Takeoff'),
  clip(200, 12, 'Climb'),
  clip(300, 12, 'Cruise'),
  clip(400, 7, 'Descent'),
  clip(420, 10),
  clip(500, 12, 'Approach', { title: 'Over the coast' }),
  clip(520, 10),
  clip(600, 30, 'Landing'),
  clip(700, 20, 'Taxi', { speed: 2 }),
]);
const where = (c: Cut) =>
  Object.fromEntries(
    c.clips.flatMap((x) => {
      const s = stillOf(x);
      return s ? [[x.id, s.file]] : [];
    }),
  );

describe('what was flown', () => {
  it('reads runways and airports however they are typed, and refuses what they can’t be', () => {
    expect(askedFor(flown, 'departure')).toBe('LPMA, runway 05, NIDUL 1W');
    expect(flownSchema.safeParse({ from: { icao: 'Madeira' }, to: {} }).success).toBe(false);
    expect(flownSchema.safeParse({ from: { runway: '37' }, to: {} }).success).toBe(false);
  });
  it('looks only for what is known and not there yet', () => {
    expect(lacking({ flown, list: [] })).toHaveLength(5);
    expect(lacking({ flown: { ...flown, star: '' }, list: [chart('approach')] })).toEqual([
      'departure-ground',
      'departure',
      'arrival-ground',
    ]);
    expect(lacking({ flown: nothingFlown(), list: [] })).toEqual([]);
  });
  it('drops the charts of a corrected runway, never the user’s own', () => {
    const own = chart('approach', { id: 'mine', by: 'own', of: '' });
    const before = chartsSchema.parse({
      flown,
      list: [...all, own],
      missing: [
        { kind: 'departure', why: 'x' },
        { kind: 'approach', why: 'y' },
      ],
    });
    const after = correct(before, { ...flown, to: { ...flown.to, runway: '25' } });
    expect(after.list.map((c) => c.id)).toEqual([
      'arrival-ground',
      'departure-ground',
      'departure',
      'mine',
    ]);
    expect(after).toMatchObject({ told: true, missing: [{ kind: 'departure' }] });
  });
});

describe('charts in the film', () => {
  it('lays each on a free clip of its part of the flight, in order', () => {
    const { cut, placed, left } = placeCharts(gate, all);
    expect(left).toEqual([]);
    expect(placed).toEqual([
      'departure-ground',
      'departure',
      'arrival',
      'approach',
      'arrival-ground',
    ]);
    expect(where(cut)).toEqual({
      c2: 'assets/plain/departure-ground.png',
      c3: 'assets/departure.png',
      c8: 'assets/arrival.png',
      // Ten seconds without words are better than twelve with a title.
      c10: 'assets/approach.png',
      c12: 'assets/plain/arrival-ground.png',
    });
    expect(cut.clips[1]?.['still']).toMatchObject({ chart: false, from: 1, crop: '100:100:0:0' });
    expect(stillOf(cut.clips[2] ?? {})?.chart).toBeUndefined();
    for (const c of cut.clips) {
      const s = stillOf(c);
      if (s) expect(s.to).toBeLessThanOrEqual((c.out - c.in) / (c.speed ?? 1));
    }
  });
  it('changes nothing the second time, and nothing that has a picture', () => {
    const { cut } = placeCharts(gate, all);
    expect(placeCharts(cut, all)).toEqual({ cut, placed: [], left: [] });
    const c3 = clipWith(cut, chart('departure')) ?? '';
    const off = takeOff(cut, c3);
    expect(off.clips[2]).not.toHaveProperty('still');
    expect(where(placeCharts(off, all).cut)).toEqual(where(cut));
  });
  it('never covers a shot the pilot set up, nor a change of camera', () => {
    const best = [{ id: 'x', seg: 'a', t0: 700, t1: 710, title: 'x' }];
    expect(placeCharts(gate, all, { best }).left).toEqual(['arrival-ground']);
    const { cut } = placeCharts(gate, [chart('approach')], { camera: { a: [505, 525] } });
    // The shots of c10 are too short now, and the longer one of c9 begins after five seconds.
    expect(where(cut)).toEqual({ c9: 'assets/approach.png' });
    expect(stillOf(cut.clips[8] ?? {})?.from).toBeGreaterThan(5);
  });
  it('says which found no room, and leaves out what is not drawn', () => {
    const short = cutOf([clip(20, 4, 'Taxi'), clip(100, 9, 'Climb')]);
    const plain = chart('approach', { drawn: '' });
    expect(undrawn({ flown, list: [...all, plain] })).toEqual([plain]);
    const r = placeCharts(short, [plain, chart('departure-ground'), chart('departure')]);
    expect(r).toMatchObject({ placed: ['departure'], left: ['departure-ground'] });
  });
});

describe('the chart of an airport', () => {
  const known = { ...flown, to: { ...flown.to, stand: 'A 5' } };
  const plain = chart('arrival-ground');
  const ringed = { ...plain, stand: 'A 5', drawn: `assets/${drawingOf(plain, 'A 5')}.png` };
  // As it was kept when the ring went round the runway.
  const old = chartSchema.parse({
    ...plain,
    stand: undefined,
    drawn: 'assets/arrival-ground.png',
  });

  it('is ready without a drawing, and looked at again only for a stand', () => {
    expect(shownFile(plain)).toBe('assets/plain/arrival-ground.png');
    expect(shownFile({ ...plain, crop: '' })).toBeNull();
    expect(shownFile({ ...plain, crop: '', by: 'own' })).toBe(plain.picture);
    expect(undrawn({ flown, list: [plain] })).toEqual([]);
    expect(undrawn({ flown: known, list: [plain] })).toEqual([plain]);
    // Looked for and not found on it: that is an answer, and nobody asks again.
    expect(undrawn({ flown: known, list: [{ ...plain, stand: 'A 5' }] })).toEqual([]);
    expect(ringed.drawn).toBe('assets/arrival-ground-stand-a-5.png');
    expect(undrawn({ flown: known, list: [ringed] })).toEqual([]);
  });
  it('tells the edit engine when nothing is drawn on it, and only then', () => {
    const still = (c: Chart) => stillOf(placeCharts(gate, [c]).cut.clips[11] ?? {});
    expect(still(plain)).toMatchObject({ file: plain.picture, chart: false });
    expect(still(ringed)?.file).toBe(ringed.drawn);
    expect(still(ringed)?.chart).toBeUndefined();
  });
  it('never shows the ring round the runway that it had once', () => {
    expect(shownFile(old)).toBe(plain.picture);
    expect(undrawn({ flown: known, list: [old] })).toEqual([old]);
    const before = placeCharts(gate, [{ ...ringed, drawn: old.drawn }]).cut;
    expect(where(before)).toEqual({ c12: 'assets/arrival-ground.png' });
    expect(clipWith(before, old)).toBe('c12');
    expect(isShown(before, old)).toBe(false);
    const was = stillOf(before.clips[11] ?? {});
    // The new picture takes its place, for as long, on the same clip.
    const swapped = placeCharts(before, [old]);
    expect(swapped).toMatchObject({ placed: ['arrival-ground'], left: [] });
    expect(where(swapped.cut)).toEqual({ c12: plain.picture });
    expect(stillOf(swapped.cut.clips[11] ?? {})).toMatchObject({
      ...{ chart: false, from: was?.from, to: was?.to },
    });
    expect(isShown(swapped.cut, old)).toBe(true);
    expect(where(placeCharts(swapped.cut, [ringed]).cut)).toEqual({ c12: ringed.drawn });
  });
  it('loses its ring when the user corrects the stand', () => {
    const c = chartsSchema.parse({ flown: known, list: [ringed, chart('approach')] });
    const [b, a] = correct(c, flown).list;
    expect(a).toMatchObject({ drawn: 'assets/approach.png' });
    expect(b).toMatchObject({ drawn: '', stand: '', crop: '100:100:0:0' });
  });
});

describe('matching a list of charts', () => {
  const list = (...rows: [string, number][]): ListedChart[] =>
    rows.map(([name, type], i) => ({ id: String(i), name, code: '', type }));
  const names = (kind: ChartKind, l: ListedChart[], f = flown) =>
    matchCharts(kind, f, l).map((c) => c.name);
  it('finds a route by its name, then by its runway', () => {
    const sids = list(
      ['SID NIDUL 1W RWY 05', 4],
      ['SID NIDUL 1W RWY 05', 5],
      ['SID ABAVI 1W RWY 05', 4],
    );
    expect(names('departure', sids)).toEqual(['SID NIDUL 1W RWY 05']);
    expect(names('departure', sids, { ...flown, sid: 'NIDU1W' })).toHaveLength(1);
    const plain = list(['SID RWY 05', 4], ['SID RWY 23', 4]);
    expect(names('departure', plain)).toEqual(['SID RWY 05']);
    expect(names('arrival', list(['STAR 1 ORTIS 1G', 5], ['STAR 2 RWY 25', 5]))).toEqual([
      'STAR 1 ORTIS 1G',
    ]);
  });
  it('tells approaches apart by runway, kind and letter', () => {
    const iap = list(
      ['IAC 1 ILS Y RWY 07', 6],
      ['IAC 3 ILS Z RWY 07', 6],
      ['IAC 4 ILS Z RWY 25', 6],
      ['IAC 5 VOR RWY 07', 6],
    );
    expect(names('approach', iap)).toEqual(['IAC 3 ILS Z RWY 07']);
    expect(names('approach', iap, { ...flown, approach: 'VOR' })).toEqual(['IAC 5 VOR RWY 07']);
    expect(names('approach', iap, { ...flown, approach: 'GLS' })).toEqual([]);
  });
  it('prefers the airport chart to a parking chart', () => {
    expect(names('arrival-ground', list(['AIRCRAFT PARKING', 3], ['AERODROME CHART', 3]))).toEqual([
      'AERODROME CHART',
    ]);
  });
});

it('looks again at files that were of no use when the route is another, not at what the user took off', () => {
  const passed = [
    { file: 'assets/charts/STAR 09.pdf', bytes: 9, why: 'It is for runway 09.' },
    { file: 'assets/charts/gcts-star.pdf', bytes: 9, why: '' },
  ];
  const c = chartsSchema.parse({
    flown,
    list: all,
    passed,
    begun: ['assets/charts/STAR 09.pdf|9'],
  });
  expect(correct(c, { ...flown, star: 'ORTI1W' })).toMatchObject({
    passed: [passed[1]],
    begun: [],
  });
  expect(correct(c, { ...flown, to: { ...flown.to, stand: '12' } }).passed).toEqual(passed);
});
it('knows a file of the user’s by the name it came with, inside the folder for charts only', () => {
  const own = (file: string) =>
    chartSchema.safeParse(chart('arrival', { by: 'own', file })).success;
  expect(own('assets/charts/AD2 GMAD-17 (1) é.pdf')).toBe(true);
  expect(own('assets/charts/../../a b.pdf')).toBe(false);
  expect(own('C:/a b.pdf')).toBe(false);
});
