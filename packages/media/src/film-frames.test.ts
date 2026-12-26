import { expect, it } from 'vitest';
import { layout, type Cut } from '@flight-studio/core';
import { filmFrames } from './prepare';

const cut: Cut = {
  intro: { seg: 'a', in: 0, out: 10, title: 'Out' },
  clips: [
    { id: 'c1', seg: 'a', in: 20, out: 40 },
    { id: 'c2', seg: 'a', in: 50, out: 51.5 },
  ],
  outro: { seg: 'a', in: 60, out: 70, title: 'Home' },
};

it('looks at the film as it plays, and not at a clip it leaves out', () => {
  // The camera changes in the middle of the short clip, so no shot in it lasts a second.
  const camera = { a: [50.7] };
  expect(layout(cut, camera).find((p) => p.id === 'c2')?.parts).toEqual([]);
  const frames = filmFrames(cut, camera);
  expect(frames).toHaveLength(9);
  expect(frames.some((f) => f.label.startsWith('c2'))).toBe(false);
  // The second of the film it is stamped with is the one it plays at: a dissolve shortens what came before.
  const c1 = layout(cut, camera).find((p) => p.id === 'c1')!;
  expect(frames[4]?.label).toBe(`c1 ${Math.round((c1.from + c1.to) / 2)}s`);
  expect(frames.every((f) => f.at >= 0 && f.at <= 70)).toBe(true);
});
