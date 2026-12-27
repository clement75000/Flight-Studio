import { describe, expect, it } from 'vitest';
import { CHART_KINDS, flownSchema, type Chart } from '@flight-studio/core';
import {
  addedWords,
  ENDS,
  missingOn,
  nextWork,
  pictureOn,
  placedWords,
  stateOf,
  tidy,
  whyNone,
} from './charts';

const flown = flownSchema.parse({ from: { icao: 'LPMA' }, to: { icao: 'GCTS' } });
const chart = (kind: Chart['kind'], o: Partial<Chart> = {}): Chart => ({
  ...{ id: kind, kind, title: kind, source: '', page: '', by: 'found', of: '', file: '' },
  ...{
    picture: `assets/plain/${kind}.png`,
    drawn: `assets/${kind}.png`,
    crop: '9:9:0:0',
    stand: '',
  },
  ...o,
});
const both = [
  chart('departure-ground', { drawn: '' }),
  chart('arrival-ground', { drawn: 'assets/arrival-ground-stand-4.png', stand: '4' }),
];

describe('what to ask Claude for next', () => {
  it('goes from finding to drawing to nothing', () => {
    const none = { list: [], missing: [], added: [] };
    expect(nextWork({ flown: flownSchema.parse({ from: {}, to: {} }), ...none })).toBe(
      'Find the charts',
    );
    expect(nextWork({ flown, ...none })).toBe('Find the charts');
    expect(nextWork({ flown, ...none, added: ['a.pdf'] })).toBe('Take in the charts you added');
    expect(nextWork({ flown, list: both.slice(1), missing: [], added: [] })).toBe(
      'Look for the missing charts',
    );
    const plain = chart('approach', { drawn: '', by: 'own' });
    expect(nextWork({ flown, list: [...both, plain], missing: [], added: [] })).toBe(
      'Have the route drawn',
    );
    expect(stateOf(plain)).toContain('not drawn');
    const known = { ...flown, to: { ...flown.to, stand: '7' } };
    expect(nextWork({ flown: known, list: both, missing: [], added: [] })).toBe(
      'Have the airport charts looked at',
    );
    expect(nextWork({ flown, list: both, missing: [], added: [] })).toBeNull();
  });
  it('says that there are new files', () => {
    expect(addedWords(['a.pdf'], false)).toContain('There is a new file');
    expect(addedWords(['a.pdf', 'b.pdf'], false)).toContain('which charts they are');
    expect(addedWords(['a.pdf', 'b.pdf'], true)).toContain('Claude looks at');
  });
  it('says what is drawn on the chart of an airport', () => {
    expect(stateOf(both[1]!)).toContain('ring round stand 4');
    expect(stateOf({ ...both[1]!, drawn: '' })).toContain('Stand 4 was not found on it');
    expect(stateOf(both[0]!)).toBe('Ready. Nothing is drawn on this one.');
    expect(stateOf({ ...both[0]!, crop: '' })).toContain('did not look at it');
  });
  it('says why there is none', () => {
    const missing = [{ kind: 'arrival-ground' as const, why: 'The site is down.' }];
    expect(whyNone({ flown, missing }, 'arrival-ground')).toBe('The site is down.');
    expect(whyNone({ flown, missing }, 'arrival')).toContain('What was flown');
    expect(whyNone({ flown, missing }, 'departure-ground')).toContain('not looked for');
  });
});

it('has every chart on one of its tabs, which say what is missing', () => {
  expect(ENDS.flatMap((e) => e.kinds)).toEqual(CHART_KINDS);
  const [departure, arrival] = ENDS;
  expect(missingOn({ flown, list: both.slice(1) }, departure.kinds)).toBe('1 chart is missing');
  expect(missingOn({ flown, list: both.slice(1) }, arrival.kinds)).toBe(false);
  const all = { ...flown, star: 'NIDUL', approach: 'ILS Z' };
  expect(missingOn({ flown: all, list: [] }, arrival.kinds)).toBe('3 charts are missing');
});

it('names what went into the film, and what found no room', () => {
  expect(placedWords(both, ['departure-ground'], [])).toBe('In the film now: Departure airport.');
  expect(placedWords(both, [], ['arrival-ground'])).toContain('No room for: Arrival airport.');
});
it('knows a chart on a clip, and a picture put there by hand', () => {
  expect(pictureOn({ still: { file: 'assets\\arrival-ground.png' } }, both)?.name).toBe(
    'Arrival airport',
  );
  // Also as it was drawn before.
  expect(pictureOn({ still: { file: 'assets/arrival-ground-stand-2.png' } }, both)?.name).toBe(
    'Arrival airport',
  );
  expect(pictureOn({ still: { file: 'assets/ofp.png' } }, both)?.name).toBe('ofp.png');
  expect(pictureOn({}, both)).toBeNull();
});
it('takes the same words, typed otherwise, for no change', () => {
  expect(tidy({ ...flown, from: { ...flown.from, icao: ' lpma ' }, sid: ' ' })).toEqual(
    tidy(flown),
  );
});
