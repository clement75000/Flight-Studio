import type { Clip, Cut } from './edl';

/** What a proposal calls a place in the cut. `called` names a clip without a title. */
export function calledIn(cut: Cut, id: string | null, called?: (clip: Clip) => string): string {
  if (id === null || id === 'intro') return 'the opening';
  if (id === 'outro') return 'the ending';
  const c = cut.clips.find((x) => x.id === id);
  return c
    ? `“${c.title || called?.(c) || c.phase || c.sub || `clip ${cut.clips.indexOf(c) + 1}`}”`
    : 'a clip that is gone';
}
