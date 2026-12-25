import { expect, it } from 'vitest';
import { inOrder, limitName, limitText, money } from './words';

const now = 1_800_000_000_000;
const limit = { kind: 'five_hour', status: 'allowed', used: 0.42, resets: now + 1000, at: now };

it('says how full a limit is only while that is known', () => {
  expect(limitText(limit, now)).toMatchObject({ used: 0.42 });
  expect(limitText(limit, now).text).toMatch(/^42% used, starts over /);
  expect(limitText({ ...limit, resets: now }, now)).toMatchObject({ used: null });
  expect(limitText({ ...limit, resets: now }, now).text).toMatch(/^Not known since/);
  expect(limitText({ ...limit, used: null, resets: null }, now).text).toBe(
    'Claude Code did not say how full',
  );
  expect(limitText({ ...limit, at: now - 25 * 3600_000 }, now).text).toMatch(/may have changed/);
  expect(limitText({ ...limit, status: 'rejected', used: 1 }, now).text).toMatch(/^Limit reached/);
});

it('names extra usage by its state', () => {
  const say = (status: string | null) =>
    limitText({ ...limit, kind: 'overage', used: null, resets: null, status }, now).text;
  expect(['using', 'rejected', 'allowed', 'new', null].map(say)).toEqual([
    'In use now',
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
