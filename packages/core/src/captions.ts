import type { Clip } from './edl';
import { hasScreen } from './bookends';
import { isDrawn } from './foreign';
import type { Placed } from './film';
import type { Caption } from './narration';
import { onFilm } from './sound';

/** Something the edit engine writes on the picture: when, and between which rows of a 1080p picture. */
export interface Written {
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly bottom: number;
}
const HEIGHT = 1080;
/** A note begins at the left. A longer one reaches the captions in the middle. */
const SHORT_NOTE = 24;

/** Where the edit engine (`edit.mjs`) writes titles and notes. When it moves them, change this too. */
export function writtenOn(film: readonly Placed[]): Written[] {
  const phaseOf = (p: Placed) => (typeof p.clip['phase'] === 'string' ? p.clip['phase'] : '');
  const recap = [...new Set(film.map(phaseOf).filter(Boolean))].join('  ›  ');
  let phase = '';
  return film.flatMap((p): Written[] => {
    const { clip, from, to } = p;
    const out: Written[] = [];
    const end = p.id === 'intro' || p.id === 'outro';
    // A clip that begins a phase shows the phase's name, unless it has a title of its own.
    const starts = !end && phaseOf(p) !== '' && phaseOf(p) !== phase;
    if (starts) phase = phaseOf(p);
    const title = typeof clip['title'] === 'string' ? clip['title'] : starts ? phase : '';
    const drawn = isDrawn(clip) || (end && hasScreen(clip, p.id === 'intro' ? 'intro' : 'outro'));
    if (title.trim() && !drawn) {
      if (end) {
        const rows = p.id === 'outro' && clip['recap'] !== false ? Math.ceil(recap.length / 70) : 0;
        const height = 160 + rows * 44;
        const at = clip['titleAt'];
        const top = at === 'top' ? 90 : at === 'bottom' ? HEIGHT - height - 90 : HEIGHT * 0.38;
        out.push({ from, to, top, bottom: top + height });
      } else out.push({ from, to: Math.min(to, from + 4.2), top: 812, bottom: 944 });
    }
    for (const n of end ? [] : ((clip as Clip).notes ?? []))
      if (n.text.length > SHORT_NOTE)
        for (const [a, b] of onFilm([p], clip.seg, n.at, n.at + (n.for ?? 4)))
          out.push({ from: a, to: b, top: 116, bottom: 174 });
    return out;
  });
}

/** Two rows of words in their box. */
const BOX = 150;
/** The top of the box: where the skill puts it, at the foot of the picture, or under a title at the top. */
const PLACES = [107, 890, 350] as const;
/** One place for all captions of a film: the first where they cover nothing, or else where they cover least. */
export function captionTop(
  captions: readonly Pick<Caption, 'from' | 'to'>[],
  written: readonly Written[],
): number {
  const covered = (top: number) =>
    written
      .filter((w) => w.top < top + BOX && w.bottom > top)
      .flatMap((w) => captions.map((c) => Math.min(c.to, w.to) - Math.max(c.from, w.from)))
      .reduce((n, s) => n + Math.max(0, s), 0);
  return PLACES.reduce<number>((best, p) => (covered(p) < covered(best) ? p : best), PLACES[0]);
}
