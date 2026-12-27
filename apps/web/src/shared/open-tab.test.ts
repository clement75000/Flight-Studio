import { expect, it } from 'vitest';
import { openTab, tabAfter } from './open-tab';

it('goes round with the arrow keys, and to either end', () => {
  expect(tabAfter('ArrowRight', 0, 3)).toBe(1);
  expect(tabAfter('ArrowRight', 2, 3)).toBe(0);
  expect(tabAfter('ArrowLeft', 0, 3)).toBe(2);
  expect(tabAfter('Home', 2, 3)).toBe(0);
  expect(tabAfter('End', 0, 3)).toBe(2);
  // The page still scrolls, and Tab still leaves the row.
  for (const key of ['ArrowDown', 'Tab', 'Enter', 'a']) expect(tabAfter(key, 1, 3)).toBeNull();
});

const ids = ['claude', 'folders', 'computer'] as const;
const on = { spending: 'claude', chartfox: 'computer' } as const;
const open = (address: string) => {
  const u = new URL(address, 'http://127.0.0.1');
  return openTab(ids, { part: u.searchParams.get('part'), hash: u.hash }, on);
};
it('opens the tab the address names, or the first', () => {
  expect(open('/settings')).toBe('claude');
  expect(open('/settings?part=folders')).toBe('folders');
  expect(open('/settings?part=gone')).toBe('claude');
});
it('still opens the right tab for a link to a part of the page', () => {
  expect(open('/settings#folders')).toBe('folders');
  expect(open('/settings#spending')).toBe('claude');
  expect(open('/settings#chartfox')).toBe('computer');
  expect(open('/settings?part=folders#spending')).toBe('claude');
  // A part that is not on this device, such as remote access on a phone.
  expect(open('/settings#remote')).toBe('claude');
});
