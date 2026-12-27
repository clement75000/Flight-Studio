import { describe, expect, it } from 'vitest';
import { flownSchema, type Chart } from '@flight-studio/core';
import { nextWork, pictureOn, placedWords, stateOf, tidy, whyNone } from './charts';

const flown = flownSchema.parse({ from: { icao: 'LPMA' }, to: { icao: 'GCTS' } });
const chart = (kind: Chart['kind'], o: Partial<Chart> = {}): Chart => ({
  ...{ id: kind, kind, title: kind, source: '', page: '', by: 'found', of: '', file: '' },
  ...{ picture: `assets/plain/${kind}.png`, drawn: `assets/${kind}.png`, crop: '9:9:0:0', ...o },
});
const both = [chart('departure-ground', { drawn: '' }), chart('arrival-ground')];

describe('what to ask Claude for next', () => {
  it('goes from finding to drawing to nothing', () => {
    const none = { list: [], missing: [] };
    expect(nextWork({ flown: flownSchema.parse({ from: {}, to: {} }), ...none })).toBe(
      'Find the charts',
    );
    expect(nextWork({ flown, ...none })).toBe('Find the charts');
    expect(nextWork({ flown, list: both.slice(1), missing: [] })).toBe(
      'Look for the missing charts',
    );
    const plain = chart('arrival-ground', { drawn: '', by: 'own' });
    expect(nextWork({ flown, list: [both[0]!, plain], missing: [] })).toBe('Have the route drawn');
    expect(stateOf(plain)).toContain('not drawn');
    expect(nextWork({ flown, list: both, missing: [] })).toBeNull();
  });
  it('says why there is none', () => {
    const missing = [{ kind: 'arrival-ground' as const, why: 'The site is down.' }];
    expect(whyNone({ flown, missing }, 'arrival-ground')).toBe('The site is down.');
    expect(whyNone({ flown, missing }, 'arrival')).toContain('What was flown');
    expect(whyNone({ flown, missing }, 'departure-ground')).toContain('not looked for');
  });
});

it('names what went into the film, and what found no room', () => {
  expect(placedWords(both, ['departure-ground'], [])).toBe('In the film now: Departure airport.');
  expect(placedWords(both, [], ['arrival-ground'])).toContain('No room for: Arrival airport.');
});
it('knows a chart on a clip, and a picture put there by hand', () => {
  expect(pictureOn({ still: { file: 'assets\\arrival-ground.png' } }, both)?.name).toBe(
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
