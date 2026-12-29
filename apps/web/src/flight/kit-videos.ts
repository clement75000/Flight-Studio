import type { KitVideo } from '@flight-studio/core';

const HIGHLIGHT = 'highlight';
const listed = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
/** The heading of a post's texts, such as `Short 1: the way down`: which video it is, and what it is about. */
export function pieceName(title: string): { name: string; about?: string } {
  const [, name, about] = /^([^:]+):\s+(\S.*)$/.exec(title.trim()) ?? [];
  if (!name || !about) return { name: title };
  return { name, about: about.charAt(0).toUpperCase() + about.slice(1) };
}
/** `the highlight and 2 Shorts`; empty for none. */
export function videoWords(videos: readonly KitVideo[], begin = ''): string {
  const shorts = videos.filter((x) => x.of !== HIGHLIGHT).length;
  return listed([
    ...(begin ? [begin] : []),
    ...(videos.length > shorts ? ['the highlight'] : []),
    ...(shorts ? [shorts === 1 ? '1 Short' : `${shorts} Shorts`] : []),
  ]);
}
/** Which videos a kit would be made for now. */
export const kitIsFor = (videos: readonly KitVideo[]): string =>
  `It is for ${videoWords(
    videos.filter((x) => x.state !== 'old'),
    'the film',
  )}.`;
const behind = (videos: readonly KitVideo[]) =>
  videos.filter((x) => x.state === 'old' && x.text === null);
/** The page where those that are left out are made again: the highlight has a tab of its own on it. */
export const whereOld = (videos: readonly KitVideo[]): string =>
  behind(videos)[0]?.of === HIGHLIGHT ? 'shorts?part=highlight' : 'shorts';
/** Why some videos are not in it; empty when all can be. */
export function leftOut(videos: readonly KitVideo[]): string {
  const old = behind(videos);
  if (!old.length) return '';
  const words = videoWords(old);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} changed since the video was made. Make the video again on the Shorts page to have it in the kit.`;
}
/** What a kit that is there still lacks, in a sentence; empty for nothing. */
export function toAdd(videos: readonly KitVideo[]): string {
  const missing = videoWords(videos.filter((x) => x.state === 'missing'));
  const changed = videoWords(videos.filter((x) => x.state === 'changed'));
  return [
    missing && `This kit has nothing yet for ${missing}.`,
    changed && `It has an earlier video of ${changed}.`,
  ]
    .filter(Boolean)
    .join(' ');
}
