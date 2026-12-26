import { describe, expect, it } from 'vitest';
import { withIds } from './edl';
import { layout } from './film';
import { captionsOf, guessSeconds, inTurn, numbered, placeLines, srt } from './narration';

const film = layout(
  withIds({
    intro: { seg: 'a', in: 0, out: 6, title: 'North' },
    clips: [
      { seg: 'a', in: 10, out: 30, phase: 'Climb' },
      { seg: 'a', in: 40, out: 60 },
    ],
    outro: { seg: 'a', in: 60, out: 68, title: 'Home' },
  }),
);
const from = (id: string) => film.find((p) => p.id === id)!.from;

describe('lines on the film', () => {
  it('begin with their clip, and wait for each other', () => {
    const placed = placeLines(
      [
        { id: 'n2', clip: 'c1', after: 2, seconds: 3 },
        { id: 'n1', clip: 'c1', after: 0, seconds: 5 },
        { id: 'n3', clip: 'gone', after: 0, seconds: 5 },
        { id: 'n4', clip: 'outro', after: 1, seconds: 30 },
      ],
      film,
    );
    expect(placed.map((p) => p.id)).toEqual(['n2', 'n1', 'n3', 'n4']);
    expect(placed[1]).toMatchObject({ at: from('c1'), late: false, over: false });
    expect(placed[0]!.at).toBeCloseTo(from('c1') + 5.6);
    expect(placed[0]!.late).toBe(true);
    expect(placed[2]!.at).toBeNull();
    expect(placed[3]).toMatchObject({ late: false, over: true });
    expect(placeLines([{ id: 'n1', clip: 'c1', after: 0, seconds: 1 }], [])[0]!.at).toBeNull();
  });
  it('are numbered, and guessed at 140 words a minute', () => {
    expect(numbered([{ clip: 'c1', after: 1, text: 'Hello' }])[0]!.id).toBe('n1');
    expect(guessSeconds('word '.repeat(70))).toBeCloseTo(30, 0);
  });
});

describe('words on the picture', () => {
  it('stand in two rows at most, one after another', () => {
    const long = captionsOf('The sea comes closer in every turn. '.repeat(8), 10, 30);
    expect(long.length).toBeGreaterThan(1);
    expect(long[0]!.from).toBe(10);
    expect(long.at(-1)!.to).toBeCloseTo(30);
    for (const c of long) {
      expect(c.text.split('\n').length).toBeLessThanOrEqual(2);
      for (const row of c.text.split('\n')) expect(row.length).toBeLessThanOrEqual(60);
    }
    expect(captionsOf('  ', 0, 1)).toEqual([]);
  });
  it('never two at a time', () => {
    const list = [
      { from: 5, to: 9, text: 'b' },
      { from: 0, to: 7, text: 'a' },
      { from: 5.1, to: 8, text: 'c' },
    ];
    expect(inTurn(list)).toEqual([
      { from: 0, to: 5, text: 'a' },
      { from: 5.1, to: 8, text: 'c' },
    ]);
  });
  it('are written as subtitles', () => {
    expect(srt([{ from: 3661.5, to: 3663, text: 'Hello' }])).toBe(
      '1\n01:01:01,500 --> 01:01:03,000\nHello\n',
    );
  });
});
