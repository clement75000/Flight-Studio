import { expect, it } from 'vitest';
import type { Effect, FlightView } from '@flight-studio/core';
import { filmOf, lane, LANE, sorted, where } from './sounds';

const clip = (id: string, title: string, from: number, to: number) => ({
  ...{ id, title, seg: 'a', in: from, out: to },
});
const v = {
  takes: [],
  moments: [],
  cut: {
    intro: { seg: 'a', in: 0, out: 4 },
    clips: [clip('c1', 'Coast', 10, 20), clip('c2', 'Landing', 30, 40)],
    outro: { seg: 'a', in: 50, out: 54 },
  },
} as unknown as FlightView;
const film = filmOf(v);
const effect = (id: string, to: Partial<Effect> = {}): Effect => ({
  ...{ id, name: id, role: 'once', why: '', search: [], file: `${id}.wav`, gain: 0 },
  places: [{ clip: 'c1', after: 1, from: 0, seconds: 2 }],
  ...to,
});
const at = (clip: string, after = 0, seconds: number | null = null) => ({
  ...{ clip, after, from: 0, seconds },
});

it('sorts the sounds by what they ask of the user', () => {
  const file = (name: string) => ({ name, file: name, at: 1 });
  const licence = { licence: 'own', credit: '' } as const;
  const s = sorted(
    {
      list: [effect('e1'), effect('e2'), effect('e3'), effect('e4', { file: null })],
      terms: { 'e1.wav': licence, 'e2.wav': licence, 'rain.wav': licence },
      left: {},
    },
    {
      files: ['e1.wav', 'e2.wav', 'rain.wav', 'new.wav'].map(file),
      states: { e1: 'playing', e2: 'some', e3: 'gone', e4: 'idea' },
    },
  );
  expect(s.asking.map((f) => f.name)).toEqual(['new.wav']);
  expect(s.heard.map((e) => e.id)).toEqual(['e1', 'e2']);
  expect(s.silent.map((e) => e.id)).toEqual(['e3']);
  expect(s.loose.map((f) => f.name)).toEqual(['rain.wav']);
  expect(s.ideas.map((e) => e.id)).toEqual(['e4']);
});

it('says when and in which clip a sound is heard', () => {
  expect(where(v, effect('e1'), film)).toBe('Once: 0:04 in Coast');
  const twice = effect('e1', { places: [at('c1', 1, 1), at('c2', 1, 1)] });
  expect(where(v, twice, film)).toMatch(/^2 times: 0:04 in Coast, 0:\d\d in Landing$/);
  expect(where(v, effect('e1', { role: 'film' }), film)).toBe('Quietly, under the whole film');
});

it('names no clip that is not in the film any more', () => {
  const some = effect('e1', { role: 'background', places: [at('c1'), at('gone')] });
  expect(where(v, some, film)).toMatch(/^Quietly, under: Coast \(0:03–0:\d\d\)$/);
  expect(where(v, effect('e1', { places: [at('gone')] }), film)).toBe('');
});

it('draws a sound where it is heard, wide enough to be seen and inside the film', () => {
  const all = lane(effect('e1', { role: 'film' }), film);
  expect(all.joins).toHaveLength(3);
  expect(all.plays).toEqual([{ x: 0, width: LANE }]);
  const [last] = lane(effect('e1', { places: [at('outro', 3)] }), film).plays;
  expect(last?.width).toBeGreaterThanOrEqual(6);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(LANE);
  expect(lane(effect('e1'), [])).toEqual({ joins: [], plays: [] });
});
