import { expect, it } from 'vitest';
import { changedByHand, moveBy, patchClip, removeClip, split, trim, type Cut } from './index';

const cut: Cut = {
  intro: { seg: 'a', in: 0, out: 6, title: 'Lisbon' },
  clips: [
    { id: 'c1', seg: 'a', in: 10, out: 30, phase: 'Taxi', why: 'It sets the place.' },
    { id: 'c2', seg: 'a', in: 40, out: 50, title: 'Rotation' },
    { id: 'c3', seg: 'b', in: 5, out: 15, title: 'Coast' },
  ],
  outro: { seg: 'b', in: 80, out: 88, title: 'Welcome' },
};

it('finds nothing in a cut that is as it was, or split without leaving anything out', () => {
  expect(changedByHand(cut, cut)).toEqual([]);
  expect(changedByHand(cut, split(cut, 'c1', 20))).toEqual([]);
  expect(changedByHand(cut, trim(cut, 'c1', 'in', 10.3))).toEqual([]);
});
it('says what was left out, trimmed, cut out of the middle and added', () => {
  expect(changedByHand(cut, removeClip(cut, 'c1'))).toEqual([
    'Left out “Taxi”, 20 s: It sets the place.',
  ]);
  expect(changedByHand(cut, trim(cut, 'c1', 'out', 18))).toEqual([
    'Made “Taxi” shorter: 8 s of footage instead of 20 s',
  ]);
  const middle = trim(split(cut, 'c1', 20), 'c4', 'in', 26);
  expect(changedByHand(cut, middle)).toEqual([
    'Made “Taxi” shorter: 14 s of footage instead of 20 s, in 2 pieces',
  ]);
  const more = { ...cut, clips: [...cut.clips, { id: 'c9', seg: 'b', in: 30, out: 35 }] };
  expect(changedByHand(cut, more)).toEqual(['Added a clip, 5 s that Claude had left out']);
});
it('knows a clip by its footage when it has another id', () => {
  const clips = cut.clips.map((c, i) => ({ ...c, id: `x${i}` }));
  expect(changedByHand(cut, { ...cut, clips })).toEqual([]);
});
it('says what was reworded, moved, sped up, and done to the opening and the ending', () => {
  let now = patchClip(cut, 'c2', { title: 'Up', sub: 'Runway 20' });
  now = patchClip(now, 'c3', { title: '' });
  now = moveBy(patchClip(now, 'c1', { speed: 4, pip: 'off' }), 'c3', -1);
  now = { ...now, intro: { ...cut.intro, out: 4 }, outro: { ...cut.outro, seg: 'a' } };
  expect(changedByHand(cut, now)).toEqual([
    'Played “Taxi” at ×4 instead of ×1',
    'Set the app’s picture in “Taxi” to off',
    'Changed the title “Rotation” to “Up”',
    'Gave “Rotation” the line under the title “Runway 20”',
    'Took the title “Coast” off “Coast”',
    'Put the clips in another order: “Taxi”, “Coast”, “Rotation”',
    'Made the opening 4 s long instead of 6 s',
    'Chose another shot for the ending',
  ]);
});
