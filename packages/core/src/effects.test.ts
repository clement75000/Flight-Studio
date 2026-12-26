import { expect, it } from 'vitest';
import { withIds } from './edl';
import { effectState, playsAt, withIdeas, type Effect } from './effects';
import { layout } from './film';

const film = layout(
  withIds({
    intro: { seg: 'a', in: 0, out: 6, title: 'North' },
    clips: [{ seg: 'a', in: 10, out: 30, phase: 'Climb' }],
    outro: { seg: 'a', in: 60, out: 68, title: 'Home' },
  }),
);
const idea = {
  ...{ name: 'Wind', role: 'background' as const, clip: 'c1', after: 2, why: 'Height' },
  search: ['wind'],
};
const effect: Effect = {
  ...{ id: 'e1', ...idea, file: 'wind.mp3', from: 0, seconds: null, gain: 0 },
};

it('plays with its clip: in the background to its end, once to the end of the sound', () => {
  const clip = film.find((p) => p.id === 'c1')!;
  expect(playsAt(effect, film)).toEqual({ at: clip.from + 2, seconds: clip.to - clip.from - 2 });
  expect(playsAt({ ...effect, role: 'once' }, film)?.seconds).toBeNull();
  expect(playsAt({ ...effect, seconds: 3 }, film)?.seconds).toBe(3);
  expect(playsAt({ ...effect, after: 100 }, film)).toBeNull();
  expect(playsAt({ ...effect, clip: 'gone' }, film)).toBeNull();
});

it('is in the film only with a file that is there and that the user has a right to', () => {
  const names = new Set(['wind.mp3']);
  const terms = { 'wind.mp3': { licence: 'own' as const, credit: '' } };
  expect(effectState(effect, film, names, terms)).toBe('playing');
  expect(effectState({ ...effect, file: null }, film, names, terms)).toBe('idea');
  expect(effectState(effect, film, new Set(), terms)).toBe('gone');
  expect(effectState(effect, film, names, {})).toBe('terms');
  expect(effectState({ ...effect, clip: 'c9' }, film, names, terms)).toBe('clip');
});

it('replaces ideas, and never what has a file', () => {
  const list = withIdeas([effect, { ...effect, id: 'e2', file: null }], [idea]);
  expect(list.map((e) => [e.id, e.file])).toEqual([
    ['e1', 'wind.mp3'],
    ['e3', null],
  ]);
});
