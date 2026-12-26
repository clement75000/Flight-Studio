import { expect, it } from 'vitest';
import { diskCheck } from './recording';

it('says how much flight fits on the disk, and what to do when it does not', () => {
  expect(diskCheck(2e9)).toMatchObject({
    state: 'bad',
    text: '2 GB free, less than 1 hour of flight',
  });
  expect(diskCheck(2e9).fix).toMatch(/under Settings/);
  expect(diskCheck(6e9)).toMatchObject({
    state: 'warn',
    text: '6 GB free, about 1 hour of flight',
  });
  const roomy = diskCheck(24e9);
  expect(roomy).toMatchObject({ state: 'ok', text: '24 GB free, about 6 hours of flight' });
  expect(roomy.fix).toBeUndefined();
});
