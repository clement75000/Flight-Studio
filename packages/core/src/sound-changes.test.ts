import { expect, it } from 'vitest';
import { withIds } from './edl';
import { effectsSchema, type Effect } from './effects';
import { layout } from './film';
import { answerSchema, changesIn, proposalSchema } from './proposal';
import {
  describeSound,
  soundChange,
  soundOpSchema,
  stillThere,
  withSoundChanges,
} from './sound-changes';

const cut = withIds({
  intro: { seg: 'a', in: 0, out: 6, title: 'North' },
  clips: [
    { seg: 'a', in: 10, out: 30, title: 'Ramp' },
    { seg: 'a', in: 40, out: 50, phase: 'Climb' },
  ],
  outro: { seg: 'a', in: 60, out: 68, title: 'Home' },
});
const film = layout(cut);
const place = { clip: 'c1', after: 0, from: 0, seconds: null };
const radio: Effect = {
  ...{ id: 'e1', name: 'Radio', why: '', search: [], file: 'radio.mp3', gain: 0 },
  ...{ role: 'once', places: [place] },
};
const heard = { seconds: 40, heard: [[0, 40]] as const };
const set = (to: object) => soundOpSchema.parse({ op: 'change', sound: 'e1', set: to, why: 'w' });
const made = (to: object) => soundChange(radio, set(to), film, heard);
const now = effectsSchema.parse({ list: [radio, { ...radio, id: 'e2', file: 'sea.mp3' }] });

it('ends a sound sooner, and leaves the others as they are', () => {
  const change = made({ places: [{ ...place, seconds: 10 }] })!;
  const after = withSoundChanges(now, [change]);
  expect(after.list[0]?.places).toEqual([{ ...place, seconds: 10 }]);
  expect(after.list[1]).toEqual(now.list[1]);
  expect(describeSound(cut, change)).toBe('Sound “Radio”: play 10 s in “Ramp”');
});

it('proposes nothing that changes nothing or can’t be played', () => {
  expect(made({})).toBeNull();
  expect(made({ gain: 0 })).toBeNull();
  expect(made({ places: [{ ...place, clip: 'gone' }] })).toBeNull();
  const op = set({ places: [{ ...place, seconds: 3 }] });
  expect(soundChange(radio, op, film, undefined)).toBeNull();
});

it('changes only what it is about, also when the user changed the rest since', () => {
  const softer = made({ gain: -6 })!;
  const moved = { ...radio, places: [{ ...place, after: 3 }] };
  expect(withSoundChanges({ ...now, list: [moved] }, [softer]).list[0]).toEqual({
    ...{ ...moved, gain: -6 },
  });
  const shorter = made({ places: [{ ...place, seconds: 5 }] })!;
  const loud = { ...radio, gain: 6 };
  expect(withSoundChanges({ ...now, list: [loud] }, [shorter]).list[0]?.gain).toBe(6);
  expect(describeSound(cut, softer)).toBe('Sound “Radio”: softer');
});

it('leaves a sound out, and does nothing to one that was placed again', () => {
  const out = soundChange(radio, { op: 'leave out', sound: 'e1', why: '' }, film, undefined)!;
  const after = withSoundChanges(now, [out]);
  expect(after.list.map((e) => e.id)).toEqual(['e2']);
  expect(after.left).toEqual({ 'radio.mp3': 'You left it out.' });
  expect(describeSound(cut, out)).toBe('Leave out the sound “Radio”');
  const again = { ...now, list: [{ ...radio, id: 'e3' }] };
  expect(stillThere(again, out)).toBe(false);
  expect(withSoundChanges(again, [out])).toEqual(again);
});

it('says in words where a sound plays', () => {
  const places = ['c1', 'c2', 'outro', 'intro'].map((clip) => ({ ...place, clip, after: 2 }));
  expect(describeSound(cut, made({ role: 'background', places, gain: 3 })!)).toBe(
    'Sound “Radio”: play quietly in “Ramp”, 2 s into it; in “Climb”, 2 s into it; in the ending, 2 s into it; and 1 more, louder',
  );
  expect(describeSound(cut, made({ role: 'film' })!)).toBe(
    'Sound “Radio”: play quietly under the whole film',
  );
});

it('reads answers and proposals from before sounds could be changed', () => {
  expect(answerSchema.parse({ say: '', ops: [] }).sounds).toEqual([]);
  expect(changesIn(proposalSchema.parse({ say: '', ops: [] }))).toBe(0);
  expect(changesIn(proposalSchema.parse({ say: '', ops: [], sounds: [made({ gain: 2 })!] }))).toBe(
    1,
  );
  expect(changesIn(null)).toBe(0);
});
