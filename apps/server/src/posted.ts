import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  idOf,
  POSTED_FORMAT,
  postedFileSchema,
  postedMarkSchema,
  postedSchema,
  type Posted,
} from '@flight-studio/core';
import { readJson, writeWhole } from './config';
import type { Flights } from './flights';
import type { Highlight } from './highlight';
import { Refused } from './refused';

const HIGHLIGHT = 'highlight';
const SITE = 'youtube';
const oldSchema = z.record(z.string(), postedSchema);
type Old = z.infer<typeof oldSchema>;
/** One video that is posted. `id`: its name in `publish/posted.json`; null for one that is still in the app's own file. */
interface Mark extends z.infer<typeof postedSchema> {
  readonly of: string;
  readonly id: string | null;
  readonly site: string;
}
/** The texts in the kit and the video each is for. */
export type Texts = readonly { readonly file: string; readonly of: string }[];

/**
 * Which videos of a flight the user has posted (ADR 0028). They are in `publish/posted.json`, which the other apps read
 * too (ADR 0029). Marks from before it, and those of texts that are not about one video, are in `studio/posted.json`.
 */
export class PostedVideos {
  constructor(
    private readonly flights: Flights,
    private readonly highlight: Highlight,
  ) {}
  private path = (id: string) => join(this.flights.folder(id), 'publish', 'posted.json');
  private oldPath = (id: string) => join(this.flights.folder(id), 'studio', 'posted.json');
  private old(id: string): Old {
    const r = oldSchema.safeParse(readJson(this.oldPath(id)) ?? {});
    return r.success ? r.data : {};
  }
  private file(id: string) {
    const r = postedFileSchema.safeParse(readJson(this.path(id)));
    return r.success ? r.data : null;
  }

  private marks(id: string, texts: Texts): Mark[] {
    const now = Object.entries(this.file(id)?.posted ?? {}).flatMap(([name, sites]) => {
      // The app marks a video as a whole. On several sites, YouTube's day and address are shown.
      const order = [SITE, ...Object.keys(sites).filter((x) => x !== SITE)];
      const [first] = order.flatMap((site) => {
        const r = postedMarkSchema.safeParse(sites[site]);
        return r.success ? [{ ...r.data, site }] : [];
      });
      if (!first) return [];
      const text = `${name}.md`;
      const { at, url: link = '', story, site } = first;
      const of = first.of ?? texts.find((t) => t.file === text)?.of ?? text;
      const told = story === undefined ? {} : { story };
      return [{ id: name, site, of, at: Date.parse(at), link, ...told }];
    });
    const before = Object.entries(this.old(id))
      .filter(([of]) => !now.some((m) => m.of === of))
      .map(([of, x]) => ({ id: null, site: SITE, of, ...x }));
    return [...before, ...now];
  }
  /** By video. A highlight that Claude has made since is another one, and not posted. */
  all(id: string, texts: Texts): Record<string, Posted> {
    const now = this.highlight.get(id)?.story;
    return Object.fromEntries(
      this.marks(id, texts)
        // Another app doesn't say which highlight it was.
        .filter((m) => m.of !== HIGHLIGHT || m.story === now || (m.id && m.story === undefined))
        .map(({ of, at, link }) => [of, { at, link }]),
    );
  }

  /**
   * Writes the mark of one video, or takes it out. What is still in the app's own file goes along to the shared one.
   * What other apps wrote stays as it is.
   */
  private change(id: string, texts: Texts, of: string, to: Mark | null): void {
    const path = this.path(id);
    const file = this.file(id);
    if (!file && existsSync(path))
      throw new Refused(
        409,
        'publish/posted.json can’t be read, so nothing is changed in it. Another app may have written a newer version. Update Flight-Studio, or move that file away.',
      );
    const marks = this.marks(id, texts);
    const was = marks.find((m) => m.of === of);
    if (!was && !to) return;
    const posted = { ...file?.posted };
    if (!to && was?.id) delete posted[was.id];
    const left: Old = {};
    const before = marks.filter((m) => !m.id && m.of !== of);
    for (const m of [...(to ? [to] : []), ...before]) {
      const { at, link, story } = m;
      const told = story === undefined ? {} : { story };
      const name = m.id ?? idOf(texts.find((t) => t.of === m.of)?.file ?? m.of);
      // Two videos can't have one name: the texts of a deleted Short may be those of another by now.
      if (!name || (m !== to && posted[name])) {
        left[m.of] = { at, link, ...told };
        continue;
      }
      const known = postedMarkSchema.safeParse(posted[name]?.[m.site]).data;
      const { url: _url, story: _story, ...rest } = known ?? {};
      posted[name] = {
        ...posted[name],
        [m.site]: {
          ...rest,
          ...{ at: new Date(at).toISOString(), ...(link ? { url: link } : {}), of: m.of, ...told },
        },
      };
    }
    if (file || Object.keys(posted).length)
      writeWhole(path, `${JSON.stringify({ ...file, schema: POSTED_FORMAT, posted }, null, 2)}\n`);
    // Last: until here each mark is in one of the two.
    if (Object.keys(left).length) writeWhole(this.oldPath(id), JSON.stringify(left, null, 2));
    else rmSync(this.oldPath(id), { force: true });
  }
  /** Said again with another address, it keeps its day. */
  mark(id: string, texts: Texts, of: string, link: string): void {
    const story = of === HIGHLIGHT ? this.highlight.get(id)?.story : undefined;
    const at = this.all(id, texts)[of]?.at ?? Date.now();
    const was = this.marks(id, texts).find((m) => m.of === of);
    this.change(id, texts, of, {
      ...{ id: was?.id ?? null, site: was?.site ?? SITE, of, at, link },
      ...(story === undefined ? {} : { story }),
    });
  }
  forget(id: string, texts: Texts, of: string): void {
    this.change(id, texts, of, null);
  }
  /** A Short was deleted, and its number may be used again: what is left of it is the texts in the kit. */
  move(id: string, texts: Texts, of: string, to: string | null): void {
    const was = this.marks(id, texts).find((m) => m.of === of);
    if (was) this.change(id, texts, of, to ? { ...was, of: to } : null);
  }
}
