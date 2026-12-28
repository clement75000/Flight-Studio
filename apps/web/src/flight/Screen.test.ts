import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Cut, FlightView } from '@flight-studio/core';
import type { Player } from './player';
import { Screen } from './Screen';

const cut: Cut = {
  intro: { seg: 'a', in: 0, out: 10, title: 'Out' },
  clips: [],
  outro: { seg: 'a', in: 60, out: 70, title: 'Home' },
};
/** How much is seen of the frame, and of each of its two videos. */
const seen = (mix: Player['mix']) => {
  const p = { mix, front: 0, title: null, current: null, broken: false, attach: () => () => {} };
  const html = renderToStaticMarkup(
    createElement(Screen, {
      ...{ v: { title: 'A flight' } as FlightView, cut, said: '' },
      p: p as unknown as Player,
    }),
  );
  return [...html.matchAll(/opacity:([\d.]+)/g)].map((m) => Number(m[1]));
};

it('fades everything in the frame as one through black, so nothing shows through a page', () => {
  expect(seen({ seen: 0.4, under: false })).toEqual([0.4, 1, 1]);
});
it('dissolves only the front video into the one under it', () => {
  expect(seen({ seen: 0.4, under: true })).toEqual([1, 0.4, 1]);
});
