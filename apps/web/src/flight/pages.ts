import { useEffect } from 'react';
import { endingOf, openerOf, type FlightView } from '@flight-studio/core';
import { flightUrl, post, useJob } from '../shared/api';

/** A title is typed with pauses: the pages are drawn once it stays as it is. */
const QUIET_MS = 2000;

/** What the title page and the end screen of the saved cut say, when a picture of one is missing; else empty. */
export function undrawn(v: Pick<FlightView, 'cut' | 'screens' | 'noOpener'>): string {
  if (!v.cut || v.noOpener) return '';
  const opener = openerOf(v.cut);
  const ending = endingOf(v.cut);
  if (!(opener && !v.screens.title) && !(ending && !v.screens.end)) return '';
  const { intro, outro } = v.cut;
  return JSON.stringify([
    opener && [intro.title, intro.sub, opener.from, opener.to],
    ending && [outro.title, outro.sub],
  ]);
}
/** Has the pages drawn again when their words have changed. Asks once for the same words. */
export function useDrawnPages(v: FlightView): void {
  const { id } = v;
  const says = undrawn(v);
  useEffect(() => {
    if (!says) return;
    const t = setTimeout(() => {
      // Without a picture the preview shows the words, and the render draws the page in any case.
      post(`${flightUrl(id)}/pages`).catch(() => {});
    }, QUIET_MS);
    return () => {
      clearTimeout(t);
    };
  }, [id, says]);
}

/** What stands in for a picture that is not there. */
export function useNoPicture(id: string, page: 'map' | 'end screen'): string {
  switch (useJob(id, 'pages')?.state) {
    case 'running':
      return `Drawing the ${page}`;
    case 'waiting':
      return `The ${page} is drawn next`;
    case 'failed':
      return `The ${page} could not be drawn for the preview. The render tries again.`;
    default:
      return page === 'map' ? 'The film shows this over a map.' : '';
  }
}
