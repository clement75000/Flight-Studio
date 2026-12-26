import { expect, it } from 'vitest';
import { captionTop, writtenOn } from './captions';
import { withIds, type Edl } from './edl';
import { layout } from './film';

const film = (change: Partial<Edl> = {}) =>
  layout(
    withIds({
      intro: { seg: 'a', in: 0, out: 6, title: 'North' },
      clips: [
        { seg: 'a', in: 10, out: 30, phase: 'Climb', title: 'Up' },
        { seg: 'a', in: 40, out: 60, phase: 'Cruise' },
      ],
      outro: { seg: 'a', in: 60, out: 68, title: 'Home' },
      ...change,
    }),
  );
const top = { seg: 'a', in: 0, out: 6, title: 'North', titleAt: 'top' as const };
const placeOf = (f: ReturnType<typeof film>, ...at: [number, number][]) =>
  captionTop(
    at.map(([from, to]) => ({ from, to })),
    writtenOn(f),
  );

it('keeps captions at the top while no title is there', () => {
  expect(placeOf(film(), [0, 5], [8, 12], [50, 60])).toBe(107);
  // The title at the top is gone before the first words come.
  expect(placeOf(film({ intro: top }), [10, 14])).toBe(107);
});

it('moves them away from a title at the top', () => {
  expect(placeOf(film({ intro: top }), [0, 5])).toBe(890);
  // The clip's own title is at the foot then: under the first title nothing is covered.
  const [, first] = film({ intro: top });
  expect(placeOf(film({ intro: top }), [0, 5], [first!.from, first!.from + 3])).toBe(350);
});

it('knows what else is written: phases under the last title, long notes, and nothing on a drawn title', () => {
  const outro = { seg: 'a', in: 60, out: 68, title: 'Home', titleAt: 'top' as const };
  const last = (f: ReturnType<typeof film>) => writtenOn(f).at(-1)!;
  expect(last(film({ outro }))).toMatchObject({ top: 90, bottom: 294 });
  expect(last(film({ outro: { ...outro, recap: false } }))).toMatchObject({ bottom: 250 });
  // The first clip's title, the name of the second one's phase, and the last title.
  expect(writtenOn(film({ intro: { ...top, drawn: true } }))).toHaveLength(3);
  const notes = [
    { at: 12, text: 'Flaps up' },
    { at: 15, text: 'The wind turns here, and so do we', for: 3 },
  ];
  const f = film({ clips: [{ seg: 'a', in: 10, out: 30, notes }] });
  const note = writtenOn(f).find((w) => w.top === 116)!;
  expect(note.to - note.from).toBeCloseTo(3);
  expect(writtenOn(f)).toHaveLength(3);
  expect(placeOf(f, [note.from, note.to])).toBe(890);
});
