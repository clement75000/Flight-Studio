import { expect, it } from 'vitest';
import { drawn } from './voice';

it('writes signs that ffmpeg would take for a command', () => {
  expect(drawn("It's 100% clear")).toBe("It's 100\\% clear");
  expect(drawn('a\\b')).toBe('a\\\\b');
});
