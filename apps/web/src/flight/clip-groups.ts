import type { Placed, TakeInfo } from '@flight-studio/core';

export interface ClipGroup {
  /** The phase of the flight; '' for the opening, the ending, and clips before the first phase. */
  readonly phase: string;
  readonly clips: readonly Placed[];
}

/** The film as a list: its clips under the phase they belong to. A phase said twice in a row is one. */
export function byPhase(placed: readonly Placed[]): ClipGroup[] {
  const groups: { phase: string; clips: Placed[] }[] = [];
  let phase = '';
  for (const c of placed) {
    const end = c.id === 'intro' || c.id === 'outro';
    const said = c.clip['phase'];
    if (!end && typeof said === 'string' && said) phase = said;
    const of = end ? '' : phase;
    const last = groups.at(-1);
    if (last?.phase === of && c.id !== 'outro') last.clips.push(c);
    else groups.push({ phase: of, clips: [c] });
  }
  return groups;
}

/** How far a list scrolls so that a row is in sight, clear of the phase that stays on top. One that was not gets a
    third of the list above it, so the clips around it show too. */
export function scrollFor(
  row: { readonly top: number; readonly height: number },
  view: { readonly top: number; readonly height: number },
  head: number,
): number {
  const seen = row.top >= view.top + head && row.top + row.height <= view.top + view.height;
  return seen ? view.top : Math.max(0, row.top - Math.max(head, view.height / 3));
}

/** The moment of a clip that its small picture shows: the sheet has one every so many seconds, and only one that
    lies in the clip tells it from the next. The nearest to its middle; null when the clip fell between two. */
export function pictured(
  c: Placed,
  takes: readonly Pick<TakeInfo, 'seg' | 'thumbs'>[],
): { seg: string; t: number } | null {
  const middle = (c.from + c.to) / 2;
  let best: { seg: string; t: number; off: number } | null = null;
  for (const part of c.parts) {
    const sheet = takes.find((t) => t.seg === part.seg)?.thumbs;
    if (!sheet) continue;
    const speed = typeof c.clip['speed'] === 'number' ? c.clip['speed'] : 1;
    for (let n = Math.ceil(part.in / sheet.every); n * sheet.every <= part.out; n++) {
      if (n >= sheet.count) break;
      const t = n * sheet.every;
      const off = Math.abs(part.from + (t - part.in) / speed - middle);
      if (!best || off < best.off) best = { seg: part.seg, t, off };
    }
  }
  return best && { seg: best.seg, t: best.t };
}
