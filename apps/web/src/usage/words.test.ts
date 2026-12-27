import { expect, it } from 'vitest';
import { inOrder, limitName, limitText, money, nearlyFull, soon } from './words';

const now = 1_800_000_000_000;
const limit = { kind: 'five_hour', status: 'allowed', used: 0.42, resets: now + 1000, at: now };

it('says how full a limit is only while that is known', () => {
  expect(limitText(limit, now)).toMatchObject({ used: 0.42, full: '42% used' });
  expect(limitText(limit, now).text).toMatch(/^Starts over .*, in 1 min$/);
  expect(limitText({ ...limit, resets: now }, now)).toMatchObject({ used: null, full: '' });
  expect(limitText({ ...limit, resets: now }, now).text).toMatch(/^Not known since/);
  expect(limitText({ ...limit, used: null, resets: null }, now).text).toBe(
    'Claude Code did not say how full',
  );
  expect(limitText({ ...limit, at: now - 25 * 3600_000 }, now).text).toMatch(/may have changed/);
  const full = { ...limit, status: 'rejected' };
  expect(limitText({ ...full, used: 1 }, now).full).toBe('Limit reached, 100% used');
  expect(limitText({ ...full, used: null }, now).text).toMatch(/^Limit reached. Starts over/);
});

it('says when, as people do', () => {
  const at = (day: number, h: number) => new Date(2026, 11, day, h, 30).getTime();
  const from = at(26, 15);
  expect(soon(at(26, 17), from)).toMatch(/^at .*30.*, in 2 h 0 min$/);
  expect(soon(at(27, 9), from)).toMatch(/^tomorrow, .*, in 18 h 0 min$/);
  expect(soon(at(27, 19), from)).toMatch(/^tomorrow, [^,]*$/);
  expect(soon(at(29, 9), from)).toMatch(
    new RegExp(`^${new Date(at(29, 9)).toLocaleDateString(undefined, { weekday: 'long' })}, `),
  );
  expect(soon(at(26, 15) + 9 * 86_400_000, from)).not.toMatch(/today|tomorrow|, in /);
});

it('names extra usage by its state', () => {
  const say = (status: string | null) =>
    limitText({ ...limit, kind: 'overage', used: null, resets: null, status }, now).text;
  expect(['using', 'rejected', 'allowed', 'new', null].map(say)).toEqual([
    'In use now, and billed on top of your plan',
    'Off, or used up',
    'Available, not in use',
    'Claude Code did not say',
    'Claude Code did not say',
  ]);
});

it('puts the limits in order, unknown ones last', () => {
  const list = ['new_one', 'overage', 'seven_day', 'five_hour'].map((kind) => ({ ...limit, kind }));
  expect(inOrder(list).map((l) => limitName(l.kind))).toEqual([
    '5-hour limit',
    'Weekly limit',
    'Extra usage',
    'Another limit (new one)',
  ]);
  expect([0, 0.004, 1.5].map(money)).toEqual(['$0.00', 'under $0.01', '$1.50']);
});

it('tells when a limit is close, until it starts over', () => {
  expect(nearlyFull([limit], now)).toBe(false);
  expect(nearlyFull([limit, { ...limit, used: 0.81 }], now)).toBe(true);
  expect(nearlyFull([{ ...limit, used: 1, resets: now }], now)).toBe(false);
  expect(nearlyFull([{ ...limit, used: null }], now)).toBe(false);
});
