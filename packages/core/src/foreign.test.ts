import { describe, expect, it } from 'vitest';
import {
  filmSeconds,
  edlSchema,
  forEngine,
  nameChapters,
  notShown,
  picturesOf,
  readForeign,
  segmentsOf,
  split,
  unsafeIn,
  withoutMissing,
  type Cut,
} from './index';

/** Modelled on a cut made with a changed edit script. The words are invented. */
const file = () => ({
  logo: true,
  intro: { seg: 'opener', in: 0, out: 4, title: 'NORTH TO SOUTH', drawn: true },
  outro: { seg: 'closer', in: 0, out: 3, title: 'THE END', recap: false, drawn: true },
  phases: ['Gate', 'Taxi'],
  cuts: { '01-day': { add: [12.5], skip: [20] } },
  dropShots: ['01-day@3'],
  beds: { wind: { seg: 'apron', in: 0, out: 9, gain: -12 } },
  sparkle: { much: true },
  clips: [
    {
      seg: '01-day',
      in: 1,
      out: 9,
      phase: 'Gate',
      sub: 'A quiet start',
      pip: 'on',
      pipSize: 480,
      notes: [{ at: 3, text: 'Doors closed', for: 4 }],
      still: { file: 'assets/chart.png', crop: '100:200:1:2', from: 0.6, to: 6 },
      glow: 3,
    },
    { seg: '01-day', in: 10, out: 20, phase: 'Taxi', speed: 2, bed: 'wind' },
  ],
});
const good = (raw: unknown, folder = ''): { cut: Cut; changed: string[] } => {
  const r = readForeign(raw, 'My flight', folder);
  if (typeof r === 'string') throw new Error(r);
  return r;
};

describe('a cut made elsewhere', () => {
  it('comes in whole, with everything nobody knows', () => {
    const { cut, changed } = good(file());
    expect(changed).toEqual([]);
    expect(cut).toEqual({
      ...file(),
      clips: file().clips.map((c, i) => ({ ...c, id: `c${i + 1}` })),
    });
    expect(edlSchema.parse(JSON.parse(JSON.stringify(cut)))).toEqual(cut);
    // Less three dips to black, and a dissolve at the camera change added at 12.5.
    expect(filmSeconds(cut)).toBeCloseTo(17.4, 1);
    expect([...segmentsOf(cut)]).toEqual([
      ['opener', 1],
      ['01-day', 2],
      ['closer', 1],
      ['apron', 1],
    ]);
    expect(picturesOf(cut)).toEqual(['assets/chart.png']);
  });

  it('says what the film and the page will not show', () => {
    const facts = notShown(good(file()).cut).join('\n');
    expect(facts).toMatch(/doesn’t know these.*: sparkle, glow\. They stay/);
    expect(facts).toMatch(/opening and the ending have their titles/);
    expect(facts).toMatch(/1 full-screen picture and 1 timed caption/);
  });

  it('refuses only what is no cut at all', () => {
    for (const raw of [null, [], 'x', {}, { clips: 'no' }, { clips: [] }, { clips: [{ in: 1 }] }])
      expect(typeof readForeign(raw, 't')).toBe('string');
    expect(readForeign({ clips: Array(1001).fill({ seg: 'a', in: 0, out: 1 }) }, 't')).toMatch(
      /more than 1000/,
    );
  });

  it('opens a broken one, and says what it changed', () => {
    const f = file();
    const { cut, changed } = good({
      ...f,
      intro: undefined,
      outro: { ...f.outro, title: '' },
      clips: [{ ...f.clips[0], speed: 0.5, id: 'intro' }, { seg: 'a', in: 'x', out: 2 }, 7],
    });
    expect(cut.clips).toHaveLength(1);
    expect(cut.clips[0]).toMatchObject({ id: 'c1', seg: '01-day' });
    expect(cut.clips[0]).not.toHaveProperty('speed');
    expect(cut.intro).toEqual({ seg: '01-day', in: 1, out: 6, title: 'My flight' });
    expect(cut.outro.title).toBe('My flight');
    expect(changed.join('\n')).toMatch(
      /its speed can’t be used[^]*Clip 2 has no usable[^]*Clip 3[^]*opening was missing[^]*ending had no title/,
    );
  });

  it('never lets a name become a path, or a value a filter', () => {
    const clip = { seg: 'a', in: 0, out: 5 };
    for (const seg of ['../x', 'C:\\x', '/etc/x', 'a/b', '..', '\\\\pc\\x', ''])
      expect(typeof readForeign({ clips: [{ ...clip, seg }] }, 't'), seg).toBe('string');
    const still = (s: object) =>
      good({ clips: [{ ...clip, still: s }] }, 'F:\\flights\\one').cut.clips[0]?.['still'];
    for (const path of [
      '../up.png',
      'assets/../../up.png',
      'C:/x.png',
      '\\\\pc\\share\\x.png',
      '/x.png',
      'F:/flights/one/../two/x.png',
      'F:/flights/onemore/x.png',
      'studio/x.png',
      'Segments\\x.png',
      'a.png/x.mp4',
      'x.png:stream.png',
      'C:x.png',
    ])
      expect(still({ file: path }), path).toBeUndefined();
    expect(still({ file: 'f:/Flights/one/assets/x.png' })).toEqual({ file: 'assets/x.png' });
    expect(still({ file: 'x.png', crop: '1:1,movie=secret' })).toBeUndefined();
    const { cut, changed } = good({
      ambient: '../x',
      beds: { '../w': { in: 0, out: 9 } },
      cuts: { a: { add: ['x'] } },
      clips: [{ ...clip, bed: 'w', pipSize: '1;movie=x', pipAt: 'x' }],
    });
    for (const k of ['ambient', 'beds', 'cuts']) expect(cut).not.toHaveProperty(k);
    expect(cut.clips[0]).toEqual({ ...clip, id: 'c1' });
    expect(changed).toHaveLength(8);
  });

  it('leaves out pictures and sounds without a file, and keeps the clips', () => {
    const { cut, changed } = withoutMissing(
      { ...good(file()).cut, ambient: 'apron' },
      new Set(['apron', 'opener']),
      new Set(['assets/chart.png']),
    );
    expect(changed).toHaveLength(3);
    expect(cut['beds']).toEqual({});
    expect(cut).not.toHaveProperty('ambient');
    expect(cut.clips.map((c) => [c['still'], c['bed']])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(cut.intro.seg).toBe('opener');
    expect(withoutMissing(good(file()).cut, new Set(), new Set()).cut).toEqual(good(file()).cut);
  });

  it('finds what would lead the edit engine out of the flight, and nothing in a good cut', () => {
    const { cut } = good(file());
    expect(unsafeIn(cut, 'D:/f')).toEqual([]);
    const [first] = cut.clips;
    if (!first) throw new Error('no clip');
    const still = (s: object) => unsafeIn({ ...cut, clips: [{ ...first, still: s }] }, 'D:\\f');
    // The skill takes a full address too: inside the flight that is fine.
    expect(still({ file: 'D:/f/assets/a.png' })).toEqual([]);
    for (const f of [
      'C:/Users/me/a.png',
      '../a.png',
      'a/../../b.png',
      '//host/share/a.png',
      'a.txt',
    ])
      expect(still({ file: f }), f).toHaveLength(1);
    expect(still({ file: 'a.png', crop: '1:1,movie=x[y]' })).toHaveLength(1);
    expect(still({ file: 'a.png', from: '1' })).toHaveLength(1);
    expect(still({})).toHaveLength(1);
    const bed = { seg: '01-day', in: 0, out: 20 };
    for (const change of [
      { intro: { ...cut.intro, seg: '../../x' } },
      { clips: [{ ...first, bed: 'x/../../y' }] },
      { clips: [{ ...first, pipSize: '1,movie=x' }] },
      { beds: { 'x/../../y': bed } },
      { beds: { hum: { ...bed, seg: '../x' } } },
      { ambient: '../x' },
    ])
      expect(unsafeIn({ ...cut, ...change }, 'D:/f'), JSON.stringify(change)).toHaveLength(1);
  });

  it('gives the edit engine no title to draw twice', () => {
    const { cut } = good(file());
    const e = forEngine(cut, (seg) => (seg === 'opener' ? [1.5, 2.5] : []));
    expect(e.intro).toMatchObject({ title: ' ', recap: false, seg: 'opener' });
    expect(e['cuts']).toEqual({
      '01-day': { add: [12.5], skip: [20] },
      opener: { skip: [1.5, 2.5] },
      closer: { skip: [] },
    });
    expect(e.clips).toBe(cut.clips);
    expect(nameChapters('0:00  \n0:04 Gate\n0:17  \n', cut)).toBe(
      '0:00 NORTH TO SOUTH\n0:04 Gate\n0:17 THE END\n',
    );
    const plain = { ...cut, intro: { ...cut.intro, drawn: false }, outro: cut.intro };
    expect(forEngine(plain, () => []).intro.title).toBe('NORTH TO SOUTH');
    const none = { ...plain, outro: plain.intro };
    expect(forEngine(none, () => [])).toBe(none);
  });

  it('keeps a picture with the half of a split where it starts', () => {
    const { cut } = good(file());
    const early = split(cut, 'c1', 5).clips;
    expect(early[0]).toHaveProperty('still');
    expect(early[1]).not.toHaveProperty('still');
    expect(early[1]?.['glow']).toBe(3);
    const first = cut.clips[0];
    if (!first) throw new Error('no clip');
    const late = split(
      { ...cut, clips: [{ ...first, still: { file: 'a.png', from: 5, to: 7 } }] },
      'c1',
      5,
    ).clips;
    expect(late[0]).not.toHaveProperty('still');
    expect(late[1]?.['still']).toEqual({ file: 'a.png', from: 1, to: 3 });
  });
});
