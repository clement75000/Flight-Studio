import { expect, it } from 'vitest';
import { withIds } from './edl';
import {
  effectsSchema,
  effectState,
  playable,
  playsAt,
  withIdeas,
  withPlaced,
  type Effect,
  type Placing,
} from './effects';
import { layout } from './film';

const film = layout(
  withIds({
    intro: { seg: 'a', in: 0, out: 6, title: 'North' },
    clips: [
      { seg: 'a', in: 10, out: 30, phase: 'Climb' },
      { seg: 'a', in: 40, out: 50, phase: 'Descent' },
    ],
    outro: { seg: 'a', in: 60, out: 68, title: 'Home' },
  }),
);
const idea = {
  ...{ name: 'Wind', role: 'background' as const, why: 'Height', search: ['wind'] },
  places: [{ clip: 'c1', after: 2 }],
};
const at = (clip: string, after = 0, from = 0, seconds: number | null = null) => ({
  ...{ clip, after, from, seconds },
});
const effect: Effect = {
  ...{ id: 'e1', ...idea, file: 'wind.mp3', gain: 0, places: [at('c1', 2)] },
};
const placed = (id: string) => film.find((p) => p.id === id)!;

it('plays with its clip: in the background to its end, once to the end of the sound', () => {
  const clip = placed('c1');
  expect(playsAt(effect, film)).toEqual([
    { at: clip.from + 2, from: 0, seconds: clip.to - clip.from - 2 },
  ]);
  expect(playsAt({ ...effect, role: 'once' }, film)[0]?.seconds).toBeNull();
  expect(playsAt({ ...effect, places: [at('c1', 2, 1, 3)] }, film)[0]).toMatchObject({
    ...{ from: 1, seconds: 3 },
  });
  expect(playsAt({ ...effect, places: [at('c1', 100)] }, film)).toEqual([]);
  expect(playsAt({ ...effect, places: [at('gone')] }, film)).toEqual([]);
});

it('plays at each of its places, and goes on over clips that follow each other', () => {
  const places = [at('outro'), at('c2'), at('c1')];
  const on = playsAt({ ...effect, places }, film);
  expect(on).toHaveLength(1);
  expect(on[0]?.at).toBe(placed('c1').from);
  expect(on[0]?.seconds).toBeCloseTo(placed('outro').to - placed('c1').from);
  // Another piece of the file is another sound, and an accent is never drawn out.
  expect(playsAt({ ...effect, places: [at('c1'), at('c2', 0, 5)] }, film)).toHaveLength(2);
  expect(playsAt({ ...effect, role: 'once', places }, film).map((p) => p.at)).toEqual(
    ['c1', 'c2', 'outro'].map((id) => placed(id).from),
  );
  expect(playsAt({ ...effect, role: 'film' }, film)).toEqual([
    { at: 0, from: 0, seconds: placed('outro').to },
  ]);
});

it('is in the film only with a file that is there and that the user has a right to', () => {
  const names = new Set(['wind.mp3']);
  const terms = { 'wind.mp3': { licence: 'own' as const, credit: '' } };
  expect(effectState(effect, film, names, terms)).toBe('playing');
  expect(effectState({ ...effect, file: null }, film, names, terms)).toBe('idea');
  expect(effectState(effect, film, new Set(), terms)).toBe('gone');
  expect(effectState(effect, film, names, {})).toBe('terms');
  expect(effectState({ ...effect, places: [at('c9')] }, film, names, terms)).toBe('clip');
  expect(effectState({ ...effect, places: [at('c1'), at('c9')] }, film, names, terms)).toBe('some');
});

it('replaces ideas, and never what has a file', () => {
  const list = withIdeas([effect, { ...effect, id: 'e2', file: null }], [idea]);
  expect(list.map((e) => [e.id, e.file])).toEqual([
    ['e1', 'wind.mp3'],
    ['e3', null],
  ]);
});

it('reads an effect from before it could play at several places', () => {
  const { places, ...rest } = effect;
  const old = { ...rest, clip: 'c1', after: 2, from: 1, seconds: 3 };
  expect(effectsSchema.parse({ list: [old] }).list).toEqual([
    { ...rest, places: [{ ...places[0], from: 1, seconds: 3 }] },
  ]);
});

it('cuts a piece out of the file that can be heard', () => {
  const takes = {
    seconds: 10,
    heard: [
      [1, 2],
      [5, 5.5],
    ] as const,
  };
  const once = (...places: Effect['places']) => playable({ role: 'once', places }, film, takes);
  // From a silence to the take after it, and to the end of that take.
  expect(once(at('c1', 0, 0), at('c2', 1, 3))).toEqual([at('c1', 0, 1, 1), at('c2', 1, 5, 0.5)]);
  // Past the last take, past the end of the file, and into clips that are not there.
  expect(once(at('c1', 0, 8), at('c1', 90), at('gone'))).toEqual([at('c1', 0, 1, 1)]);
  expect(once(at('c1', 0, 5, 60))).toEqual([at('c1', 0, 5, 5)]);
  // A background goes on to the end of its clip, and not round and round a second of sound.
  const under = (p: Effect['places'][number]) =>
    playable({ role: 'background', places: [p] }, film, { seconds: 60, heard: [[0, 60]] });
  expect(under(at('c2', 0, 20, 500))).toEqual([at('c2', 0, 20)]);
  expect(under(at('c2', 0, 59, 3))).toEqual([at('c2', 0, 0, 3)]);
  expect(playable({ role: 'film', places: [at('c2', 3, 9)] }, film, takes)).toEqual([
    at('intro', 0, 1),
  ]);
  expect(playable({ role: 'film', places: [at('c2')] }, film, { seconds: 9, heard: [] })).toEqual(
    [],
  );
});

it('takes in where Claude laid the files, and says why one is left out', () => {
  const own = { licence: 'own' as const, credit: '' };
  const files = ['a.wav', 'b.wav', 'c.wav', 'd.wav', 'e.wav'];
  const now = effectsSchema.parse({
    list: [{ ...effect, id: 'e4', file: null }, effect],
    terms: Object.fromEntries(['wind.mp3', ...files.slice(0, 4)].map((f) => [f, own])),
    left: { 'd.wav': 'You left it out.' },
  });
  const sound = (file: string, places = [at('c1')]): Placing => ({
    ...{ file, idea: 'e4', name: file, why: 'No alarm sounded.', role: 'once', places, gain: 0 },
  });
  const heard = new Map(files.map((f) => [f, { seconds: 2, heard: [[0, 2]] as const }]));
  const next = withPlaced(
    now,
    files,
    // Files that were taken out, removed, or never asked about change nothing.
    [sound('a.wav'), sound('b.wav', []), sound('d.wav'), sound('e.wav'), sound('x.wav')],
    film,
    heard,
  );
  // The idea it answers is done, and what else plays stays.
  expect(next.list.map((e) => [e.id, e.file])).toEqual([
    ['e1', 'wind.mp3'],
    ['e5', 'a.wav'],
  ]);
  expect(next.list[1]?.search).toEqual(['wind']);
  expect(next.left).toEqual({
    'b.wav': 'No alarm sounded.',
    'c.wav': 'Claude found no place for it in this film.',
    'd.wav': 'You left it out.',
  });
  // Placed again, it takes the place of what it was.
  const again = withPlaced(next, ['a.wav'], [sound('a.wav', [at('c2')])], film, heard);
  expect(again.list.map((e) => e.places[0]?.clip)).toEqual(['c1', 'c2']);
});
