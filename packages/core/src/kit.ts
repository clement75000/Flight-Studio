import { z } from 'zod';

/** Reads the studio skill's copy files (publish/*.md) into parts to paste. Odd files never throw. */
export interface CopyPart {
  readonly label: string;
  readonly text: string;
  readonly count: number;
  readonly limit: number | null;
}
export interface CopyPiece {
  readonly file: string;
  readonly title: string;
  readonly video: string | null;
  readonly pictures: readonly string[];
  /** The thumbnail Claude would use, when its text names one. */
  readonly pick: string | null;
  /** What it says beside the texts to paste: settings, licences, what to check. Markdown. */
  readonly notes: string;
  readonly parts: readonly CopyPart[];
  readonly holes: readonly string[];
}

/**
 * What the user settled on for posting. Where a video has a `.json` in the kit, the title and the thumbnail to post are
 * kept there (ADR 0029); the rest stays beside the kit.
 */
export const kitChoicesSchema = z.object({
  /** The chosen title of each piece, by the piece's file: its words, as Claude wrote them. */
  titles: z.record(z.string().max(200), z.string().max(500)).default({}),
  /** The file of the chosen thumbnail of each piece. */
  pictures: z.record(z.string().max(200), z.string().max(500)).default({}),
  /** A title the user wrote for a piece, beside Claude's. */
  own: z.record(z.string().max(200), z.string().max(500)).default({}),
  /** What goes in place of `[LIVERY AUTHOR]` and the like, by that name. */
  fills: z.record(z.string().max(200), z.string().max(500)).default({}),
});
export type KitChoices = z.infer<typeof kitChoicesSchema>;

/** What a picture with the user's words can show: a picture of the kit made again, or a moment of the video. */
export type KitBack =
  | { readonly id: string; readonly picture: string }
  | { readonly id: string; readonly seg: string; readonly at: number };
/** How many pictures one request makes, at most. */
export const MOST_PICTURES = 6;
export const kitPicturesSchema = z.object({
  /** The texts of the video they are for. */
  file: z.string().max(200),
  /** The large lines, the first in white and the second in yellow, then the small one under them. */
  first: z.string().trim().min(1).max(60),
  second: z.string().trim().max(60).default(''),
  sub: z.string().trim().max(60).default(''),
  /** One picture is made on each of these. */
  on: z.array(z.string().max(500)).min(1).max(MOST_PICTURES),
});
export type KitPictures = z.infer<typeof kitPicturesSchema>;
/** Whether a post is for an upright video. `of` is the video it was made for, when that is known. */
export const isUpright = (file: string, of: string | undefined): boolean =>
  of === undefined ? file.startsWith('short-') : of !== 'highlight';
/** A text with what the user filled in. What is still open stays as it was. */
export const fillIn = (text: string, fills: KitChoices['fills']): string =>
  Object.entries(fills).reduce(
    (now, [hole, by]) => (by.trim() ? now.replaceAll(hole, () => by.trim()) : now),
    text,
  );

const LIMITS: readonly [RegExp, number][] = [
  [/hashtag/i, 2200],
  [/title/i, 100],
  [/tags/i, 500],
  [/description/i, 5000],
  [/caption/i, 2200],
  [/reddit/i, 40000],
  [/bluesky|\bx\b/i, 280],
  [/discord/i, 2000],
];

/** YouTube counts commas between tags, and quotes around a tag of several words. */
export function tagCount(text: string): number {
  const tags = text
    .replaceAll('\n', ',')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return (
    tags.reduce((a, t) => a + t.length + (t.includes(' ') ? 2 : 0), 0) +
    Math.max(0, tags.length - 1)
  );
}

/** Whether a heading or the name of a part is about YouTube's tags field. */
export const isTags = (name: string): boolean => /^(?:youtube(?:’s|'s)?\s+)?tags\b/i.test(name);

/** How long a part is, the way the site it is for counts it. */
export const partCount = (label: string, text: string): number =>
  /\btags\b/i.test(label) ? tagCount(text) : text.length;

/** A text to paste, with its length and what its site allows. */
export const copyPart = (label: string, text: string): CopyPart => ({
  label,
  text,
  count: partCount(label, text),
  limit: LIMITS.find(([r]) => r.test(label))?.[1] ?? null,
});
/** What only the user knows, still open in a text: `[LIVERY AUTHOR]`. */
export const holesOf = (text: string): string[] => [
  ...new Set(text.match(/\[[A-Z0-9][A-Z0-9 .'/-]{2,}\](?!\()/g) ?? []),
];

/** `Tags: a, b` or `- **Tags** (278 characters):`, and what follows on that line. */
const TAGS_LINE =
  /^\s*(?:[-*]\s+)?[*_]*(?:youtube(?:’s|'s)?\s+)?tags[*_]*\s*(?:\([^)]*\))?[*_]*\s*:[*_]*\s*(.*)$/i;
const FENCE = /^\s*```/;
const BULLET = /^\s*(?:[-*]|\d+[.)])\s+/;
/** Where a list of tags ends: at an empty line, or where something else begins. */
const NOT_TAGS = /^\s*$|^\s*(?:#|>|```|-{3,}\s*$)|^[^,]*:/;

/**
 * The tags written as plain words from this line on: with commas, or one on each line. Null when
 * the lines are a sentence. `next` is the first line after them.
 */
function plainTags(
  lines: readonly string[],
  from: number,
  first = lines[from] ?? '',
): { text: string; next: number } | null {
  const own = [first];
  let next = from + 1;
  if (NOT_TAGS.test(first)) return null;
  const bullets = BULLET.test(first);
  for (; next < lines.length; next++) {
    const line = lines[next] ?? '';
    if (NOT_TAGS.test(line) || BULLET.test(line) !== bullets) break;
    own.push(line);
  }
  const words = own.map((l) => l.replace(BULLET, '').replaceAll(/[*`]/g, '').trim());
  // A line that goes on below is one line, as in all Markdown.
  const text = words.join(!bullets && words.some((l) => l.includes(',')) ? ' ' : ', ');
  const tags = text
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const none = tags.length === 1 && /^(?:none|no\b|n\/a|todo|-+$)/i.test(tags[0] ?? '');
  if (!tags.length || none || /[.!?:]$/.test(text) || tags.some((t) => t.split(/\s+/).length > 6))
    return null;
  return { text: tags.join(', '), next };
}

/** The first picture named on a line about the thumbnail: the skill names its pick before the others. */
const pickOf = (rest: readonly string[]): string | null =>
  rest
    .filter((l) => /\bthumbnail\b/i.test(l))
    .map((l) => /miniatures\/[\w.-]+\.(?:jpe?g|png)/i.exec(l)?.[0])
    .find((f) => f !== undefined) ?? null;

/** Not a line of hashtags, which begins with the same sign. */
const HEADING = /^#{1,6}\s/;
/** What is left without the texts to paste: no title, no line that only names the video, no empty heading. */
function notesOf(rest: readonly string[]): string {
  const lines = rest.filter(
    (l) => !/^#\s/.test(l) && !/^[\s*-]*video[\s*]*:/i.test(l) && !/^\s*-{3,}\s*$/.test(l),
  );
  return lines
    .filter((l, i) => {
      if (!HEADING.test(l)) return true;
      const next = lines.slice(i + 1).find((x) => x.trim());
      return next !== undefined && !HEADING.test(next);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function readCopy(file: string, text: string): CopyPiece {
  const lines = text.replaceAll('\r', '').split('\n');
  const title =
    lines
      .find((l) => /^#\s/.test(l))
      ?.replace(/^#\s+/, '')
      .trim() ?? file.replace(/\.md$/, '');
  const parts: CopyPart[] = [];
  let heading = '';
  const quote: string[] = [];
  let buffer: string[] = [];
  let mode: 'fence' | 'rule' | null = null;
  const seen = new Map<string, number>();
  const rest: string[] = [];
  /** Tags are expected as plain words, on the lines that come next. */
  let expected = false;
  /** The next block has the tags, whatever its heading says. */
  let named = false;
  /** Lines before this one were read already. */
  let next = 0;
  const push = (body: string, name = heading || title) => {
    let clean = body.replace(/^\n+|\n+$/g, '');
    if (!clean.trim()) return;
    if (named || isTags(name)) {
      name = /^(?:\s*#[^\s#]+)+\s*$/.test(clean) ? 'Hashtags' : 'Tags';
      clean = clean.trim();
    }
    named = expected = false;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    parts.push({ ...copyPart(name, clean), label: n > 1 ? `${name} ${n}` : name });
  };
  for (const [i, line] of lines.entries()) {
    if (i < next) continue;
    const fence = FENCE.test(line);
    const rule = /^\s*-{3,}\s*$/.test(line);
    if (mode === 'fence') {
      if (fence) {
        push(buffer.join('\n'));
        mode = null;
      } else buffer.push(line);
      continue;
    }
    if (mode === 'rule') {
      if (rule) {
        push(buffer.join('\n'));
        mode = null;
      } else buffer.push(line);
      continue;
    }
    const h = /^#{2,6}\s+(.*)$/.exec(line);
    if (h?.[1]) {
      flushQuote();
      heading = h[1].trim();
      rest.push(line);
      named = false;
      // Where a block has the tags, the words around it are notes.
      const end = lines.findIndex((l, n) => n > i && HEADING.test(l));
      const section = lines.slice(i + 1, end < 0 ? undefined : end);
      expected = isTags(heading) && !section.some((l) => FENCE.test(l) || /^\s*>/.test(l));
      continue;
    }
    if (fence) {
      flushQuote();
      mode = 'fence';
      buffer = [];
      continue;
    }
    if (rule && lines.slice(i + 1).some((l) => /^\s*-{3,}\s*$/.test(l))) {
      flushQuote();
      mode = 'rule';
      buffer = [];
      continue;
    }
    if (/^\s*>/.test(line)) {
      quote.push(line.replace(/^\s*>\s?/, ''));
      continue;
    }
    flushQuote();
    const after = TAGS_LINE.exec(line)?.[1];
    if (after === '') {
      named = expected = true;
      continue;
    }
    const tags =
      after !== undefined
        ? plainTags(lines, i, after)
        : expected && line.trim()
          ? plainTags(lines, i)
          : null;
    if (tags) {
      push(tags.text, 'Tags');
      next = tags.next;
      continue;
    }
    // Something else came first: a block further down is not the tags.
    if (line.trim()) named = false;
    const numbered = /title/i.test(heading)
      ? /^\s*(?:\d+[.)]|[-*])\s+(.+)$/.exec(line)?.[1]
      : undefined;
    if (numbered)
      push(
        numbered
          .replaceAll(/\*\*|`/g, '')
          .replace(/\s*(?:←.*|\((?:pick|best|recommended|\d+\s*(?:chars?|characters?)?)\))$/i, '')
          .trim(),
      );
    else rest.push(line);
  }
  flushQuote();
  if (mode) push(buffer.join('\n'));
  const files = [...new Set(text.match(/(?:videos|miniatures|screenshots)\/[\w.-]+\.\w+/g) ?? [])];
  return {
    file,
    title,
    parts,
    video: files.find((f) => /\.(mp4|mov)$/i.test(f)) ?? null,
    pictures: files.filter((f) => /\.(jpe?g|png)$/i.test(f)),
    pick: pickOf(rest),
    notes: notesOf(rest),
    holes: holesOf(text),
  };
  function flushQuote() {
    if (quote.length) push(quote.join('\n'));
    quote.length = 0;
  }
}
