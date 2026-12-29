import { describe, expect, it } from 'vitest';
import type { KitVideo } from '@flight-studio/core';
import { kitIsFor, leftOut, pieceName, toAdd, whereOld } from './kit-videos';

const video = (of: string, state: KitVideo['state']): KitVideo => ({
  ...{ of, name: of, state },
  text: state === 'in' || state === 'changed' ? `${of}.md` : null,
});

describe('the videos of a kit, in words', () => {
  it('tells which video it is from what it is about', () => {
    expect(pieceName('Short 1: the way down')).toEqual({ name: 'Short 1', about: 'The way down' });
    expect(pieceName('Short: Dawn: the wait')).toEqual({ name: 'Short', about: 'Dawn: the wait' });
    expect(pieceName('Lisbon at 18:30')).toEqual({ name: 'Lisbon at 18:30' });
    expect(pieceName('YouTube:')).toEqual({ name: 'YouTube:' });
  });
  it('says which ones it is for', () => {
    expect(kitIsFor([])).toBe('It is for the film.');
    expect(kitIsFor([video('highlight', 'missing'), video('1', 'in'), video('2', 'missing')])).toBe(
      'It is for the film, the highlight and 2 Shorts.',
    );
    expect(kitIsFor([video('highlight', 'old'), video('1', 'missing')])).toBe(
      'It is for the film and 1 Short.',
    );
  });
  it('says what is left out, and why', () => {
    expect(leftOut([video('1', 'missing')])).toBe('');
    expect(leftOut([video('highlight', 'old')])).toMatch(/^The highlight changed since/);
  });
  it('knows where they are made again', () => {
    expect(whereOld([video('1', 'in'), video('highlight', 'old')])).toBe('shorts?part=highlight');
    expect(whereOld([video('highlight', 'in'), video('1', 'old')])).toBe('shorts');
  });
  it('says what is still to add', () => {
    expect(toAdd([video('1', 'in'), video('2', 'old')])).toBe('');
    expect(toAdd([video('highlight', 'missing'), video('1', 'changed')])).toBe(
      'This kit has nothing yet for the highlight. It has an earlier video of 1 Short.',
    );
  });
});
