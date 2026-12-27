import { settingsSchema } from '@flight-studio/core';
import { expect, it } from 'vitest';
import { change, changes, clashes, NOTHING, settle } from './draft';

const saved = settingsSchema.parse({ style: 'Short', cap: 2 });

it('sends only what differs from what is saved', () => {
  const d = change(change(NOTHING, saved, 'style', 'Slow'), saved, 'cap', null);
  expect(changes(d, saved)).toEqual({ style: 'Slow', cap: null });
  expect(changes(change(d, saved, 'cap', 2), saved)).toEqual({ style: 'Slow' });
});

it('keeps a change when something else is saved elsewhere, and tells when it is the same setting', () => {
  const d = change(NOTHING, saved, 'style', 'Slow');
  const landing = { ...saved, landing: 'nothing' as const };
  expect(changes(d, landing)).toEqual({ style: 'Slow' });
  expect(clashes(d, landing)).toEqual([]);
  const learned = { ...saved, style: 'Learned' };
  expect(clashes(d, learned)).toEqual(['style']);
  // Still told after more typing.
  expect(clashes(change(d, learned, 'style', 'Slower'), learned)).toEqual(['style']);
  expect(changes(d, { ...saved, style: 'Slow' })).toEqual({});
});

it('keeps what was typed while a save ran, and lets go of what the server wrote in its own way', () => {
  let d = change(NOTHING, saved, 'library', 'D:/Flights');
  d = change(d, saved, 'style', 'Slow');
  const sent = changes(d, saved);
  d = settle(change(d, saved, 'style', 'Slower'), sent);
  expect(changes(d, { ...saved, library: 'D:\\Flights', style: 'Slow' })).toEqual({
    style: 'Slower',
  });
});

it('knows a setting with parts by what it holds', () => {
  const work = { cut: { model: 'opus' as const, effort: '' as const } };
  const d = change(NOTHING, saved, 'work', work);
  expect(changes(d, saved)).toEqual({ work });
  // Put back by hand, or saved and read anew: nothing is left to save.
  expect(changes(change(d, saved, 'work', {}), saved)).toEqual({});
  expect(changes(d, { ...saved, work: structuredClone(work) })).toEqual({});
  expect(changes(change(d, saved, 'formats', structuredClone(saved.formats)), saved)).toEqual({
    work,
  });
  expect(clashes(d, { ...saved, work: { note: { model: 'haiku', effort: '' } } })).toEqual([
    'work',
  ]);
});
