// The shape of a flight: its altitude over time is the top edge of its picture. Heights go from 0, the ground, to 1.

/** How much of the picture lies under the ground line, so the lowest part still shows something. */
export const GROUND = 0.31;
/** The altitude eases over this many steps, as an aircraft does. */
const ease = (h: readonly number[], r: number) =>
  h.map((_, i) => {
    const near = h.slice(Math.max(0, i - r), i + r + 1);
    return near.reduce((a, x) => a + x, 0) / near.length;
  });

/** From the top of the box, in percent, for a height. */
export const topOf = (height: number, ground = GROUND): number =>
  Math.round((1 - ground) * (1 - height) * 1000) / 10;

/** A clip path with the heights as its top edge. Without heights it is the whole box. */
export function skyline(heights: readonly number[], ground = GROUND): string {
  if (heights.length < 2) return 'none';
  const edge = heights.map(
    (h, i) => `${((i / (heights.length - 1)) * 100).toFixed(2)}% ${topOf(h, ground)}%`,
  );
  return `polygon(${edge.join(', ')}, 100% 100%, 0% 100%)`;
}

/** Where the words of the Flights page lie: up to this far across, the picture may only be this high. */
const WORDS = [
  { across: 0.18, height: 0.06 },
  { across: 0.29, height: 0.5 },
];
/**
 * The outline with room for words in the sky at its start. Most flights have it: they taxi first. One that is
 * filmed from the air on starts further to the right instead.
 */
export function withRoom(outline: readonly number[]): number[] {
  const flight = outline.length > 1 ? outline : [1, 1];
  const count = 121;
  const from = (start: number) =>
    ease(
      Array.from({ length: count }, (_, i) => {
        const x = i / (count - 1);
        if (x < start) return 0;
        const at = ((x - start) / (1 - start)) * (flight.length - 1);
        const a = flight[Math.floor(at)] ?? 0;
        const b = flight[Math.ceil(at)] ?? a;
        return a + (b - a) * (at % 1);
      }),
      start ? 4 : 1,
    );
  const fits = (h: readonly number[]) =>
    WORDS.every((w) => h.every((x, i) => i / (count - 1) > w.across || x <= w.height));
  for (let start = 0; start < 0.36; start += 0.03) {
    const h = from(start);
    if (fits(h)) return h;
  }
  return from(0.36);
}
