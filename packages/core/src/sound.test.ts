import { describe, expect, it } from 'vitest';
import { layout } from './film';
import { withIds } from './edl';
import {
  joined,
  keepScore,
  musicParts,
  onFilm,
  scoreSpec,
  soundSchema,
  strongest,
  termsSchema,
  trackFor,
  tuneAt,
  type MusicPlan,
} from './sound';

const cut = withIds({
  intro: { seg: 'a', in: 50, out: 56, title: 'North' },
  clips: [
    { seg: 'a', in: 0, out: 20, phase: 'Taxi', speed: 2 },
    { seg: 'a', in: 30, out: 45, phase: 'Climb' },
    { seg: 'b', in: 0, out: 20, phase: 'Climb' },
  ],
  outro: { seg: 'b', in: 30, out: 38, title: 'Home' },
});
const film = layout(cut);
const seconds = film.at(-1)!.to;

describe('what is heard of a take on the film', () => {
  it('follows the clip, and its speed', () => {
    const [w] = onFilm(film, 'a', 4, 8);
    const clip = film.find((p) => p.id === 'c1')!;
    expect(w![1] - w![0]).toBeCloseTo(2, 1);
    expect(w![0]).toBeGreaterThan(clip.from);
  });
  it('is nothing outside the cut, and only the part that was kept', () => {
    expect(onFilm(film, 'a', 21, 29)).toEqual([]);
    expect(onFilm(film, 'c', 0, 100)).toEqual([]);
    const [w] = onFilm(film, 'a', 25, 32);
    expect(w![0]).toBeCloseTo(film.find((p) => p.id === 'c2')!.from, 1);
  });
  it('joins windows that touch', () => {
    expect(
      joined([
        [8, 9],
        [1, 3],
        [3.5, 5],
        [2, 4],
      ]),
    ).toEqual([
      [1, 5],
      [8, 9],
    ]);
  });
});

describe('the score of a film', () => {
  const tempo = { bpm: 90, beats: 4 };
  const bar = (4 * 60) / 90;
  const whole = (n: number) => Math.abs(n / bar - Math.round(n / bar)) < 0.001;
  it('puts sections on bars, accents on beats, and rings out under the ending', () => {
    const s = scoreSpec(
      {
        energy: [
          { clip: 'c2', level: 3 },
          { clip: 'gone', level: 2 },
        ],
        hits: ['c2', 'c3', 'gone'],
      },
      film,
      seconds,
      tempo,
    );
    expect(s.sections[0]).toEqual({ at: 0, energy: 1 });
    expect(s.sections.map((x) => x.energy)).toEqual([1, 3, 0]);
    for (const x of s.sections) expect(whole(x.at)).toBe(true);
    expect(s.sections.at(-1)!.at).toBeLessThanOrEqual(film.at(-1)!.from);
    expect(s.hits).toHaveLength(2);
    for (const h of s.hits) expect(h.at * 1.5).toBeCloseTo(Math.round(h.at * 1.5), 2);
  });
  it('has a shape without a brief, and for a very short film', () => {
    expect(scoreSpec(null, film, seconds, tempo).sections.length).toBeGreaterThan(2);
    const short = scoreSpec(null, film.slice(0, 1), 3, tempo);
    expect(short.sections.every((x) => x.at < 3)).toBe(true);
  });
});

it('wants the credit a licence asks for', () => {
  expect(termsSchema.safeParse({ licence: 'cc-by', credit: ' ' }).success).toBe(false);
  expect(termsSchema.safeParse({ licence: 'own' }).success).toBe(true);
});

describe('several tracks in one film', () => {
  const from = (id: string) => film.find((p) => p.id === id)!.from;
  const part = (clip: string, track: string | null, at = 0) => ({
    ...{ clip, track, from: at, gain: 0, why: '' },
  });
  const plan = (...parts: MusicPlan['parts']): MusicPlan => ({
    asked: ['a', 'b'],
    parts,
    left: {},
  });
  const heard = (p: MusicPlan | null, use = ['a', 'b']) =>
    musicParts(p, use, film).map((x) => [x.track, x.at, x.to]);

  it('changes the music where the plan says, from the first second to the last', () => {
    expect(heard(plan(part('c1', 'a'), part('c3', 'b')))).toEqual([
      ['a', 0, from('c3')],
      ['b', from('c3'), seconds],
    ]);
    // A clip or a track that is gone, the same one twice, and one that would be over at once.
    expect(heard(plan(part('intro', 'a'), part('c9', 'b')))).toEqual([['a', 0, seconds]]);
    expect(heard(plan(part('intro', 'x'), part('c2', 'b')))).toEqual([['b', 0, seconds]]);
    expect(heard(plan(part('intro', 'a'), part('c2', 'a')))).toEqual([['a', 0, seconds]]);
    expect(heard(plan(part('intro', 'a'), part('outro', 'b')))).toHaveLength(1);
    expect(heard(plan(part('intro', 'a'), part('c2', null), part('c3', 'b')))).toHaveLength(3);
  });
  it('has one track throughout, and lets several take turns when nobody chose', () => {
    expect(heard(plan(part('c3', 'b')), ['a'])).toEqual([['a', 0, seconds]]);
    expect(heard(null, [])).toEqual([]);
    const long = film.map((p) => ({ ...p, from: p.from * 3, to: p.to * 3 }));
    const turns = musicParts(null, ['a', 'b', 'c'], long);
    expect(turns.map((p) => p.track)).toEqual(['a', 'b', 'c']);
    expect(turns[0]!.at).toBe(0);
    for (const p of turns) expect(long.some((c) => c.from === p.at)).toBe(true);
    expect(turns.at(-1)!.to).toBe(seconds * 3);
    // Too short a film for all of them.
    expect(musicParts(null, ['a', 'b', 'c', 'd'], film).length).toBeLessThan(3);
  });
  it('starts on a phrase, and has a reason for each track that is not heard', () => {
    const one = { seconds: 60, bpm: 90, phrases: [20, 40], every: 5, energy: [0] };
    const kept = keepScore(
      {
        parts: [part('intro', 'a', 27), part('c1', 'x'), part('c2', 'a', 90)],
        left: [{ track: 'b', why: 'Too loud.' }],
      },
      new Map([
        ['a', one],
        ['b', one],
        ['c', one],
      ]),
    );
    expect(kept.parts.map((p) => [p.track, p.from])).toEqual([
      ['a', 20],
      ['a', 0],
    ]);
    expect(kept.asked).toEqual(['a', 'b', 'c']);
    expect(kept.left).toEqual({
      ...{ b: 'Too loud.', c: 'Claude found no place for it in this film.' },
    });
  });
  it('gives a Short the music of its place in the film', () => {
    const parts = musicParts(plan(part('intro', 'a'), part('c3', 'b')), ['a', 'b'], film);
    const short = film.filter((p) => p.id === 'c3');
    expect(trackFor(parts, film, short)).toBe('b');
    expect(trackFor(parts, film, film.slice(1, 2))).toBe('a');
    expect(trackFor([], film, short)).toBeNull();
  });
  it('starts a Short where the track is strongest, and whole', () => {
    const heard = { seconds: 60, bpm: 100, phrases: [15, 30, 50], every: 10 };
    const energy = [-45, -30, -20, -3, 0, -2];
    expect(strongest({ ...heard, energy }, 25)).toBe(30);
    // A quiet start is left behind, but the stretch must fit in the track.
    expect(strongest({ ...heard, energy }, 40)).toBe(15);
    expect(strongest({ ...heard, energy }, 58)).toBe(0);
    expect(strongest({ ...heard, energy: [0, 0, -9, -9, -9, -9] }, 20)).toBe(0);
  });
  it('plays in a preview from where the video has it, and again when it is too short', () => {
    const heard = {
      seconds: 60,
      bpm: 100,
      phrases: [30],
      every: 10,
      energy: [-9, -9, -9, 0, 0, 0],
    };
    const tune = { file: 'music/own/x.mp3', heard };
    expect(tuneAt(tune, 5, 25, 60)).toEqual({ at: 35, repeats: false });
    expect(tuneAt(tune, 70, 90, 60)).toEqual({ at: 10, repeats: true });
    expect(tuneAt({ ...tune, heard: null }, 25, 90, 20)).toEqual({ at: 5, repeats: true });
    expect(tuneAt({ ...tune, heard: null }, 25, 90, Number.NaN)).toEqual({ at: 25, repeats: true });
  });
  it('reads the one track of a film from before', () => {
    expect(soundSchema.parse({ music: 'own/x.mp3', level: 'lead' })).toEqual({
      ...{ use: ['own/x.mp3'], level: 'lead', terms: {} },
    });
    expect(soundSchema.parse({ music: null }).use).toEqual([]);
    expect(soundSchema.parse({}).use).toEqual([]);
  });
});
