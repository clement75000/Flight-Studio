/** Which tab a key leads to, by its place in the row; null for a key that is not about tabs. */
export function tabAfter(key: string, at: number, of: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (at + 1) % of;
    case 'ArrowLeft':
      return (at - 1 + of) % of;
    case 'Home':
      return 0;
    case 'End':
      return of - 1;
    default:
      return null;
  }
}

/** What the address of a page says about its tabs. */
export interface Asked {
  /** `?part=folders`: the tab the user opened. */
  readonly part: string | null;
  /** `#spending`: a link to a tab, or to something on one. */
  readonly hash: string;
}
/** The tab an address opens; the first when it names none that is there. `on`: the tab where something else is. */
export function openTab<T extends string>(
  ids: readonly [T, ...T[]],
  { part, hash }: Asked,
  on: Readonly<Partial<Record<string, T>>> = {},
): T {
  const to = hash.replace(/^#/, '');
  const there = (id: string | null | undefined) => ids.find((x) => x === id);
  return there(on[to]) ?? there(to) ?? there(part) ?? ids[0];
}
