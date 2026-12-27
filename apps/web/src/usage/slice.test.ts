import { expect, it } from 'vitest';
import { asked, readSlice, writeSlice } from './slice';

const from = (s: string) => new URLSearchParams(s);
it('reads the address, and what it does not know as at first', () => {
  expect(readSlice(from('period=year&by=x'))).toEqual({
    period: 'month',
    by: 'cost',
    sort: 'newest',
    flight: undefined,
    kind: undefined,
    model: undefined,
  });
  expect(readSlice(from('period=all&by=tokens&flight='))).toMatchObject({
    period: 'all',
    by: 'tokens',
    flight: '',
  });
});

it('changes only what is asked, and keeps the address short', () => {
  const at = writeSlice(from('part=requests&kind=Critic'), { period: 'week', flight: '' });
  expect(at.toString()).toBe('part=requests&kind=Critic&period=week&flight=');
  expect(writeSlice(at, { period: 'month', flight: undefined }).toString()).toBe(
    'part=requests&kind=Critic',
  );
});

it('asks the server for the next flight too, and not for what only the page knows', () => {
  expect(asked(readSlice(from('flight=&by=tokens&kind=First cut')))).toBe(
    'period=month&sort=newest&flight=&kind=First+cut',
  );
});
