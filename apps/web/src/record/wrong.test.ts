import { describe, expect, it } from 'vitest';
import type { Recording } from '@flight-studio/core';
import { ApiError } from '../shared/api';
import { refused, wrongWith } from './wrong';

const NOW = 1_000_000;
const rec = (o: Partial<Recording> = {}): Recording => ({
  flight: 'f',
  take: '01-take',
  mode: 'game',
  test: false,
  pid: 1,
  startedAt: NOW - 60_000,
  beat: NOW - 500,
  state: 'recording',
  message: '',
  bytes: 1e9,
  freeBytes: 100e9,
  simulator: true,
  aircraft: '',
  phase: 'Cruise',
  alt: 36000,
  ias: 270,
  sound: true,
  ...o,
});

describe('what is wrong with a recording', () => {
  it('is nothing when picture, sound and data come in', () => {
    expect(wrongWith(rec(), NOW, false)).toBeNull();
  });
  it('gives sound and data a moment to come up', () => {
    const young = { sound: false, simulator: false, startedAt: NOW - 1000 };
    expect(wrongWith(rec(young), NOW, false)).toBeNull();
    expect(wrongWith(rec({ ...young, startedAt: NOW - 9000 }), NOW, false)?.what).toBe(
      'No sound, no flight data',
    );
  });
  it('names all of it, the disk first', () => {
    const w = wrongWith(rec({ freeBytes: 6.1e9, sound: false }), NOW, false);
    expect(w?.what).toBe('Only 6.1 GB left on the disk, no sound');
    expect(w?.so).toMatch(/^At 2 GB/);
    expect(wrongWith(rec({ simulator: false }), NOW, false)?.so).toMatch(/comes back by itself/);
  });
  it('claims nothing it can’t know: a lost page, or a recorder that says nothing', () => {
    expect(wrongWith(rec({ sound: false }), NOW, true)?.what).toMatch(/lost Flight-Studio/);
    expect(wrongWith(rec({ beat: NOW - 11_000, sound: false }), NOW, false)?.what).toBe(
      'The recorder has stopped answering',
    );
    // While it saves it measures, and is silent for longer.
    expect(wrongWith(rec({ beat: NOW - 60_000, state: 'finishing' }), NOW, false)).toBeNull();
  });
});

it('says why a key did nothing, in few words when the app is gone', () => {
  expect(refused(new ApiError(0, 'a long story'))).toMatch(/^Flight-Studio is not answering/);
  expect(refused(new ApiError(409, 'That shot no longer fits.'))).toBe('That shot no longer fits.');
});
