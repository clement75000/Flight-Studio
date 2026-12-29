import { join } from 'node:path';
import { z } from 'zod';
import { postedSchema, type Posted } from '@flight-studio/core';
import { readJson, writeWhole } from './config';
import type { Flights } from './flights';
import type { Highlight } from './highlight';

const HIGHLIGHT = 'highlight';
const fileSchema = z.record(z.string(), postedSchema);

/** Which videos of a flight the user has posted (ADR 0028). Not in `kit.json`: the page saves that one whole. */
export class PostedVideos {
  constructor(
    private readonly flights: Flights,
    private readonly highlight: Highlight,
  ) {}
  private path = (id: string) => join(this.flights.folder(id), 'studio', 'posted.json');
  private read(id: string): z.infer<typeof fileSchema> {
    const r = fileSchema.safeParse(readJson(this.path(id)) ?? {});
    return r.success ? r.data : {};
  }
  private write(id: string, all: z.infer<typeof fileSchema>): void {
    writeWhole(this.path(id), JSON.stringify(all, null, 2));
  }
  /** By video. A highlight that Claude has made since is another one, and not posted. */
  all(id: string): Record<string, Posted> {
    const now = this.highlight.get(id)?.story;
    return Object.fromEntries(
      Object.entries(this.read(id))
        .filter(([of, x]) => of !== HIGHLIGHT || x.story === now)
        .map(([of, { at, link }]) => [of, { at, link }]),
    );
  }
  /** Said again with another address, it keeps its day. */
  mark(id: string, of: string, link: string): void {
    const story = of === HIGHLIGHT ? this.highlight.get(id)?.story : undefined;
    const at = this.all(id)[of]?.at ?? Date.now();
    this.write(id, {
      ...this.read(id),
      [of]: { at, link, ...(story === undefined ? {} : { story }) },
    });
  }
  forget(id: string, of: string): void {
    const { [of]: was, ...rest } = this.read(id);
    if (was) this.write(id, rest);
  }
  /** A Short was deleted, and its number may be used again: what is left of it is the texts in the kit. */
  move(id: string, of: string, to: string | null): void {
    const { [of]: was, ...rest } = this.read(id);
    if (was) this.write(id, to ? { ...rest, [to]: was } : rest);
  }
}
