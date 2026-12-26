import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { writeWhole } from './config';

/** The subtitle file the app wrote beside the film, with its content, in studio/rendered.json. */
export const subtitlesSchema = z.object({
  file: z.string().regex(/^final(-\d+)?\.srt$/),
  hash: z.string(),
});
export type Subtitles = z.infer<typeof subtitlesSchema>;

const nameOf = (n: number) => (n === 1 ? 'final.srt' : `final-${n}.srt`);
const hashOf = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

/** What the last render wrote. Version 0.1.1 kept no record: it wrote final.srt right before rendered.json. */
export function writtenBy(dir: string, kept: Subtitles | null | undefined): Subtitles | null {
  if (kept !== undefined) return kept;
  try {
    const file = join(dir, nameOf(1));
    const before = statSync(join(dir, 'studio', 'rendered.json')).mtimeMs - statSync(file).mtimeMs;
    return before >= 0 && before < 10_000
      ? { file: nameOf(1), hash: hashOf(readFileSync(file)) }
      : null;
  } catch {
    return null;
  }
}

/**
 * Puts subtitles beside the film they belong to, in place of those of the last render. A file that the app did
 * not write, or that was changed since, is the user's: it stays, and the new one gets another name.
 */
export function putSubtitles(dir: string, last: Subtitles | null, text: string): Subtitles | null {
  if (last)
    try {
      const file = join(dir, last.file);
      if (hashOf(readFileSync(file)) === last.hash) rmSync(file);
    } catch {
      // Gone already, or open in another program: then it stays.
    }
  if (!text) return null;
  let n = 1;
  while (existsSync(join(dir, nameOf(n)))) n++;
  writeWhole(join(dir, nameOf(n)), text);
  return { file: nameOf(n), hash: hashOf(text) };
}
