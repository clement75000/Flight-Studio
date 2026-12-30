import {
  fillIn,
  isTags,
  partCount,
  wholeLink,
  type CopyPart,
  type CopyPiece,
  type Kit,
  type KitChoices,
} from '@flight-studio/core';

/** A text of the kit with what the user filled in. */
export interface PostText extends CopyPart {
  /** As Claude wrote it: what a choice is kept by. */
  readonly was: string;
  /** The user wrote it. */
  readonly own?: boolean;
  /** What only the user knows and is still open in it. */
  readonly blanks: readonly string[];
}
/** One thing to post, settled: what is chosen, and the rest to choose from. */
export interface Post {
  readonly titles: readonly PostText[];
  readonly title: PostText | null;
  readonly picture: string | null;
  readonly texts: readonly PostText[];
}

export function settled(piece: CopyPiece, mine: KitChoices): Post {
  const filled = (x: CopyPart): PostText => {
    const text = fillIn(x.text, mine.fills);
    return {
      ...x,
      text,
      count: partCount(x.label, text),
      was: x.text,
      blanks: piece.holes.filter((h) => text.includes(h)),
    };
  };
  const all = piece.parts.map(filled);
  const claudes = all.filter((x) => /title/i.test(x.label));
  const text = mine.own[piece.file]?.trim();
  const titles = text
    ? [
        ...claudes,
        { ...filled({ label: 'Your own title', text, count: 0, limit: TITLE_LIMIT }), own: true },
      ]
    : claudes;
  return {
    titles,
    title: titles.find((x) => x.was === mine.titles[piece.file]) ?? titles[0] ?? null,
    picture:
      piece.pictures.find((f) => f === mine.pictures[piece.file]) ??
      piece.pictures.find((f) => f === piece.pick) ??
      piece.pictures[0] ??
      null,
    texts: all.filter((x) => !titles.includes(x)),
  };
}

/** What YouTube allows a title. */
const TITLE_LIMIT = 100;

export type Take =
  | { readonly kind: 'text'; readonly name: string; readonly text: PostText }
  | { readonly kind: 'picture'; readonly name: string; readonly file: string };
/** What to take along after the film, in the order YouTube asks for it. A picture is a thumbnail only to a film. */
export function takes(p: Post, film: boolean): Take[] {
  const texts = p.texts.map((text): Take => ({ kind: 'text', name: text.label, text }));
  // After the description, or where there is none, right after the title.
  const at = p.texts.findIndex((x) => /description/i.test(x.label)) + 1;
  return [
    ...(p.title ? [{ kind: 'text', name: 'Title', text: p.title } as const] : []),
    ...texts.slice(0, at),
    ...(p.picture
      ? [{ kind: 'picture', name: film ? 'Thumbnail' : 'Picture', file: p.picture } as const]
      : []),
    ...texts.slice(at),
  ];
}

/** The tab on which something to take is chosen. */
export const partOf = (x: Take): 'title' | 'thumbnail' | 'texts' =>
  x.kind === 'picture' ? 'thumbnail' : x.name === 'Title' ? 'title' : 'texts';

/** How a text begins: its first line with words, as a site shows it before "more". */
export const beginning = (text: string): string =>
  text
    .split('\n')
    .map((x) => x.trim())
    .find(Boolean) ?? '';

export const tooLong = (x: CopyPart): boolean => x.limit !== null && x.count > x.limit;
/** Whether a text comes near what its site allows: before that, its length is no news. */
export const nearLimit = (x: CopyPart): boolean => x.limit !== null && x.count > x.limit * 0.8;

const NO_TAGS =
  'This kit has no tags for YouTube. The film can be posted without them; a new kit is asked for them.';
/** What Claude says beside the texts, with what its index asks to check. The index's lists of files are left out. */
export function postingNotes(piece: CopyPiece, kit: Pick<Kit, 'index'>): string {
  const asks = kit.index
    .replaceAll('\r', '')
    .split(/^(?=#{1,6}\s)/m)
    .filter((s) => /^#+\s.*(?:before posting|not verified)/i.test(s) && s.includes('\n'));
  const none = piece.file.startsWith('youtube-') && !piece.parts.some((x) => isTags(x.label));
  return [none ? NO_TAGS : '', piece.notes, ...asks.map((s) => s.trim())]
    .filter(Boolean)
    .join('\n\n');
}

/** `[LIVERY AUTHOR]` as a label. */
export const named = (hole: string) => {
  const words = hole.slice(1, -1).toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
/** Whether what is asked for is an address, as in `[LINK TO THE FULL FLIGHT]`. */
export const isLink = (hole: string): boolean => /^\[LINK\b/.test(hole);
/** Addresses typed without their beginning get it: YouTube makes no link of them otherwise. */
export const wholeLinks = (fills: KitChoices['fills']): KitChoices['fills'] =>
  Object.fromEntries(
    Object.entries(fills).map(([hole, by]) => [hole, isLink(hole) ? wholeLink(by) : by]),
  );
/** A text cut where something is still open, so it can be shown. */
export const around = (text: string, blanks: readonly string[]) =>
  blanks
    .reduce<string[]>(
      (parts, b) =>
        parts.flatMap((p) =>
          blanks.includes(p) ? [p] : p.split(b).flatMap((x, i) => (i ? [b, x] : [x])),
        ),
      [text],
    )
    .filter(Boolean)
    .map((x) => ({ text: x, blank: blanks.includes(x) }));
