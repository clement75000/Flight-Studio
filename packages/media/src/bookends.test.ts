import { expect, it } from 'vitest';
import { readBuilt } from './bookends';

it('reads how long the segments are, and which shots lag', () => {
  // As the skill's bookends.mjs prints it.
  const log = `opener take-1 1146-1149.8: 2 % repeated frames, longest hold 1
opener take-1 3815-3818.5: 19 % repeated frames, longest hold 3: WARNING, looks laggy
outro take-1 5601-5608: 0 % repeated frames, longest hold 0
title fully in at 12.30 s, drop at 14.6 s: WARNING, make the shots 2.30 s longer
segments/opener.mp4: 20.11 s
  "intro": { "seg": "opener", "in": 0, "out": 20.11, "title": "X", "drawn": true }
segments/outro.mp4: 14.50 s`;
  expect(readBuilt(log)).toEqual({
    laggy: [{ of: 'opener', shot: 1 }],
    seconds: { opener: 20.11, outro: 14.5 },
  });
});
