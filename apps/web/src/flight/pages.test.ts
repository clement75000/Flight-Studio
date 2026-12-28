import { expect, it } from 'vitest';
import type { Cut } from '@flight-studio/core';
import { undrawn } from './pages';

const place = { lat: 32.7, lon: -16.8, code: 'LPMA', sub: '' };
const shots = [{ seg: 'a', in: 10, out: 14 }];
const cut: Cut = {
  intro: {
    ...{ seg: 'a', in: 0, out: 8, title: 'Out', sub: 'One' },
    screen: { from: place, to: { ...place, lat: 28 }, shots },
  },
  clips: [],
  outro: { seg: 'a', in: 80, out: 90, title: 'Home', screen: { shots } },
};
const drawn = { title: 'title.png?1', end: 'end.png?1' };
const v = (o: object = {}) => ({ cut, screens: drawn, noOpener: '', ...o });

it('asks for the pages only when a picture is missing, and again for other words', () => {
  expect(undrawn(v())).toBe('');
  const says = undrawn(v({ screens: { ...drawn, title: null } }));
  expect(says).toContain('One');
  const other = { ...cut, intro: { ...cut.intro, sub: 'Two' } };
  expect(undrawn(v({ cut: other, screens: { ...drawn, title: null } }))).not.toBe(says);
  expect(undrawn(v({ screens: { ...drawn, end: null } }))).not.toBe('');
});
it('asks for none that the cut doesn’t have, or that this PC can’t draw', () => {
  const none = { title: null, end: null };
  const { screen: _a, ...intro } = cut.intro;
  const { screen: _b, ...outro } = cut.outro;
  expect(undrawn(v({ cut: { ...cut, intro, outro }, screens: none }))).toBe('');
  expect(undrawn(v({ cut: null, screens: none }))).toBe('');
  expect(undrawn(v({ screens: none, noOpener: 'Too old' }))).toBe('');
});
