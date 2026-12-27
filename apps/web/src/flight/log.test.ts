import { describe, expect, it } from 'vitest';
import type { Moment } from '@flight-studio/core';
import { afterwards, kindsOf, shownAt, whatNow } from './log';

const m = (id: string, t0: number, kind: Moment['kind'] = 'flight'): Moment => ({
  id,
  seg: '01-take',
  t0,
  t1: t0 + 5,
  kind,
  title: id,
  detail: '',
  must: false,
});
const list = [m('engine', 0), m('brake', 0), m('rotation', 10), m('gear', 10.2), m('cruise', 60)];

describe('the moment on show', () => {
  it('is the last one that began', () => {
    expect(shownAt(list, 5)?.id).toBe('brake');
    expect(shownAt(list, 59)?.id).toBe('gear');
    expect(shownAt([m('late', 4)], 1)).toBeUndefined();
  });
  it('is the one that was picked, when others begin with it', () => {
    expect(shownAt(list, 0, 'engine')?.id).toBe('engine');
    expect(shownAt(list, 10, 'rotation')?.id).toBe('rotation');
  });
  it('goes on from there, and back', () => {
    expect(shownAt(list, 60, 'rotation')?.id).toBe('cruise');
    expect(shownAt(list, 5, 'rotation')?.id).toBe('brake');
  });
  it('can’t be one that is not listed', () => {
    expect(shownAt(list.slice(2), 10, 'engine')?.id).toBe('gear');
  });
});

it('counts the kinds in one order, whatever happened first', () => {
  const kinds = kindsOf([m('a', 0, 'problem'), m('b', 1, 'mark'), m('c', 2), m('d', 3, 'problem')]);
  expect(kinds).toEqual([
    { kind: 'flight', count: 1 },
    { kind: 'mark', count: 1 },
    { kind: 'problem', count: 2 },
  ]);
});

it('says what comes after the footage', () => {
  expect(afterwards({ landing: ['cut', 'critic'] })).toContain('critic');
  expect(afterwards({ landing: ['cut'] })).toBe('Then Claude makes a first cut.');
  expect(afterwards({ landing: ['charts', 'cut', 'critic'] })).toBe(
    'Then Claude finds the charts of the flight, makes a first cut and looks at it as a critic.',
  );
  expect(afterwards({ landing: ['charts', 'cut', 'render'] })).toBe(
    'Then Claude finds the charts of the flight and makes a first cut. After that, the film is rendered.',
  );
  expect(afterwards({ landing: [] })).toContain('you can ask');
});

it('says what to do about a cut or a note that failed', () => {
  expect(whatNow({ kind: 'cut' }, { cut: null })).toContain('First cut');
  expect(whatNow({ kind: 'note' }, { cut: null })).toContain('Claude’s panel');
  expect(whatNow({ kind: 'render' }, { cut: null })).toBe('');
});
