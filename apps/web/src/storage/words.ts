import {
  ownBytes,
  sharedBytes,
  type Again,
  type FlightSize,
  type Part,
  type Sizes,
} from '@flight-studio/core';

/** Like `size`, and small amounts are said as they are: this page adds them up. */
export const space = (b: number): string =>
  b >= 1e9
    ? `${(b / 1e9).toFixed(1)} GB`
    : b >= 1e6
      ? `${Math.round(b / 1e6)} MB`
      : b > 0
        ? 'under 1 MB'
        : 'nothing';

export const AGAIN: Record<Again, string> = {
  copies: 'Editing copies of the footage',
  previews: 'Previews and thumbnails',
  sheets: 'Contact sheets for Claude',
  work: 'Working files of the last render',
  leftovers: 'Leftovers of work that was cut short',
};

const part = ({ own, shared }: Part): string =>
  shared
    ? `${own ? `${space(own)}, and ` : ''}${space(shared)} shared with the original, no extra space`
    : space(own);
/** What a flight is made of, for its row. Parts with nothing in them are left out. */
export function partsOf(s: Sizes): { name: string; text: string }[] {
  const all: [string, Part][] = [
    ['Recordings', s.recordings],
    ['Editing files', s.editing],
    ['Film and publish kit', s.films],
    ['Other', s.other],
  ];
  return all.filter(([, p]) => p.own + p.shared > 0).map(([name, p]) => ({ name, text: part(p) }));
}
/** What takes most first, and the newest first where that says nothing. */
export const bySize = (l: readonly FlightSize[]): FlightSize[] =>
  l.toSorted((a, b) => {
    const [x, y] = [a, b].map((f) => (f.sizes ? ownBytes(f.sizes) : 0));
    return (y ?? 0) - (x ?? 0) || b.at - a.at;
  });
/** The size on a flight's row. */
export const cardSize = (s: Sizes): string =>
  ownBytes(s) < 1e6 && sharedBytes(s) > 0 ? 'No extra space' : space(ownBytes(s));

/** "a", "a and b", "a, b and 3 more". */
export const some = (l: readonly string[]): string =>
  l.length > 3
    ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more`
    : l.length > 1
      ? `${l.slice(0, -1).join(', ')} and ${l.at(-1) ?? ''}`
      : (l[0] ?? '');
