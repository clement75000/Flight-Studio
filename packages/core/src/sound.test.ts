import { describe, expect, it } from 'vitest';
import { layout } from './film';
import { withIds } from './edl';
import { joined, onFilm, scoreSpec, termsSchema } from './sound';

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
