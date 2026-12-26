import { expect, it } from 'vitest';
import { tooShort } from './music';

const film = {
  file: 'final.mp4',
  bytes: 1,
  at: 1,
  current: true,
  musicEnds: 75,
  subtitles: false,
};

it('says where the music ends, for a film that is up to date', () => {
  expect(tooShort(film)).toContain('The music ends at 1:15');
  expect(tooShort({ ...film, musicEnds: null })).toBe('');
  expect(tooShort({ ...film, current: false })).toBe('');
  expect(tooShort(undefined)).toBe('');
});
