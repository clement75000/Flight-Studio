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

/** What the user settled on for posting. The kit's own files are never changed. */
export const kitChoicesSchema = z.object({
  /** The chosen title of each piece, by the piece's file: its words, as Claude wrote them. */
  titles: z.record(z.string().max(200), z.string().max(500)).default({}),
  /** The file of the chosen thumbnail of each piece. */
  pictures: z.record(z.string().max(200), z.string().max(500)).default({}),
  /** What goes in place of `[LIVERY AUTHOR]` and the like, by that name. */
  fills: z.record(z.string().max(200), z.string().max(500)).default({}),
});
export type KitChoices = z.infer<typeof kitChoicesSchema>;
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

/** How long a part is, the way the site it is for counts it. */
export const partCount = (label: string, text: string): number =>
  /tags/i.test(label) && !/hashtag/i.test(label) ? tagCount(text) : text.length;

/** The first picture named on a line about the thumbnail: the skill names its pick before the others. */
const pickOf = (rest: readonly string[]): string | null =>
  rest
    .filter((l) => /\bthumbnail\b/i.test(l))
    .map((l) => /miniatures\/[\w.-]+\.(?:jpe?g|png)/i.exec(l)?.[0])
    .find((f) => f !== undefined) ?? null;

/** What is left without the texts to paste: no title, no line that only names the video, no empty heading. */
function notesOf(rest: readonly string[]): string {
  const lines = rest.filter(
    (l) => !/^#\s/.test(l) && !/^[\s*-]*video[\s*]*:/i.test(l) && !/^\s*-{3,}\s*$/.test(l),
  );
  return lines
    .filter((l, i) => {
      if (!/^#/.test(l)) return true;
      const next = lines.slice(i + 1).find((x) => x.trim());
      return next !== undefined && !/^#/.test(next);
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
  const push = (body: string, name = heading || title) => {
    const clean = body.replace(/^\n+|\n+$/g, '');
    if (!clean.trim()) return;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    parts.push({
      label: n > 1 ? `${name} ${n}` : name,
      text: clean,
      count: partCount(name, clean),
      limit: LIMITS.find(([r]) => r.test(name))?.[1] ?? null,
    });
  };
  for (const [i, line] of lines.entries()) {
    const fence = /^\s*```/.test(line);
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
    holes: [...new Set(text.match(/\[[A-Z0-9][A-Z0-9 .'/-]{2,}\](?!\()/g) ?? [])],
  };
  function flushQuote() {
    if (quote.length) push(quote.join('\n'));
    quote.length = 0;
  }
}
