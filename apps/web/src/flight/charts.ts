import {
  askedFor,
  CHART_NAMES,
  chartIn,
  isGround,
  isShown,
  lacking,
  nothingFlown,
  shownFile,
  stillOf,
  undrawn,
  type Chart,
  type ChartKind,
  type ChartsView,
  type Cut,
  type Flown,
} from '@flight-studio/core';

/** The charts of either end of the flight, a tab each. */
export const ENDS = [
  { id: 'departure', name: 'Departure', kinds: ['departure-ground', 'departure'] },
  { id: 'arrival', name: 'Arrival', kinds: ['arrival', 'approach', 'arrival-ground'] },
] as const satisfies readonly { id: string; name: string; kinds: readonly ChartKind[] }[];
/** What a closed tab has to say: a chart the flight used that is not there. */
export function missingOn(c: Pick<ChartsView, 'flown' | 'list'>, kinds: readonly ChartKind[]) {
  const n = lacking(c).filter((k) => kinds.includes(k)).length;
  return n > 0 && (n === 1 ? '1 chart is missing' : `${n} charts are missing`);
}

/** What to ask Claude for next, as the key says it. Null: everything is there. */
export function nextWork(
  c: Pick<ChartsView, 'flown' | 'list' | 'missing' | 'added'>,
): string | null {
  if (c.added.length) return 'Take in the charts you added';
  if (!c.flown.from.icao && !c.flown.to.icao) return 'Find the charts';
  if (lacking(c).length)
    return c.list.length || c.missing.length ? 'Look for the missing charts' : 'Find the charts';
  const left = undrawn(c);
  if (!left.length) return null;
  return left.every((x) => isGround(x.kind))
    ? 'Have the airport charts looked at'
    : 'Have the route drawn';
}
const HOW: Record<ChartKind, string> = {
  'departure-ground': 'Write the airport under What was flown.',
  departure: 'No departure route is known. If there was one, write it under What was flown.',
  arrival: 'No arrival route is known. If there was one, write it under What was flown.',
  approach: 'No approach is known. Write it under What was flown, such as ILS Z.',
  'arrival-ground': 'Write the airport under What was flown.',
};
/** Why there is no chart of a kind. */
export function whyNone(c: Pick<ChartsView, 'flown' | 'missing'>, kind: ChartKind): string {
  if (!askedFor(c.flown, kind)) return HOW[kind];
  return c.missing.find((m) => m.kind === kind)?.why ?? 'It was not looked for yet.';
}
/** Files in the flight's folder that wait to be looked at. */
export const addedWords = ({ length: n }: readonly string[], busy: boolean): string =>
  `${n === 1 ? 'There is a new file' : `There are ${n} new files`} in this flight’s folder for charts. ${
    busy
      ? 'Claude looks at what was added.'
      : `Claude can say which ${n === 1 ? 'chart it is' : 'charts they are'}.`
  }`;
/** Whether a chart can be shown in the film, in words. */
export function stateOf(c: Chart): string {
  if (shownFile(c) === null)
    return c.by === 'own' ? 'The route is not drawn on it yet.' : 'Claude did not look at it yet.';
  if (!isGround(c.kind)) return 'The route is drawn on it.';
  if (!c.stand) return 'Ready. Nothing is drawn on this one.';
  return c.drawn
    ? `Ready, with a ring round stand ${c.stand}.`
    : `Ready. Stand ${c.stand} was not found on it, so nothing is drawn.`;
}
export const ready = (list: readonly Chart[]): Chart[] => list.filter((c) => shownFile(c) !== null);
/** Charts that could go into the film and are not there, or only as they were drawn before. */
export const waiting = (cut: Cut, list: readonly Chart[]): Chart[] =>
  ready(list).filter((c) => !isShown(cut, c));

const names = (list: readonly Chart[]) => list.map((c) => CHART_NAMES[c.kind]).join(', ');
/** What came of putting charts in the film. */
export function placedWords(
  list: readonly Chart[],
  placed: readonly string[],
  left: readonly string[],
) {
  const of = (ids: readonly string[]) => names(list.filter((c) => ids.includes(c.id)));
  return [
    placed.length ? `In the film now: ${of(placed)}.` : '',
    left.length
      ? `No room for: ${of(left)}. A chart needs a clip of six seconds or more from one camera, in its part of the flight.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}
/** What a picture over a clip is: one of the charts, or a file put there by hand. */
export function pictureOn(clip: Record<string, unknown>, list: readonly Chart[]) {
  const still = stillOf(clip);
  if (!still) return null;
  const chart = chartIn(list, still.file);
  return {
    file: still.file.replaceAll('\\', '/'),
    name: chart ? CHART_NAMES[chart.kind] : (still.file.split(/[\\/]/).at(-1) ?? still.file),
  };
}
/** Trims what was typed, so that the same words are no change. */
export const tidy = (f: Flown): Flown => {
  const end = (e: Flown['from']) => ({
    icao: e.icao.trim().toUpperCase(),
    runway: e.runway.trim().toUpperCase(),
    stand: e.stand.trim(),
  });
  const { sid, star, approach } = f;
  return {
    ...nothingFlown(),
    ...{ from: end(f.from), to: end(f.to) },
    ...{ sid: sid.trim(), star: star.trim(), approach: approach.trim() },
  };
};
