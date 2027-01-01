import { z } from 'zod';
import type { Kit } from './api';

/** The long film, as the videos of a flight are named: `highlight`, the number of a Short, or this. */
export const FILM = 'film';
/** Where the texts of the other videos have the address of the film. */
export const FULL_FLIGHT = '[LINK TO THE FULL FLIGHT]';

/** An address as it was typed, with its beginning when that was left out. */
export const wholeLink = (typed: string): string => {
  const to = typed.trim();
  return /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(to) ? `https://${to}` : to;
};
/** Whether it can be opened from a page: an address on the web and nothing else. */
export const isWebLink = (link: string): boolean => /^https?:\/\/[^\s/]/i.test(link);

export const postedLinkSchema = z
  .string()
  .max(500)
  .transform(wholeLink)
  .refine((x) => !x || isWebLink(x));
/** What the user said of a video they posted. The app never posts, so it can't know by itself. */
export const postedSchema = z.object({
  at: z.number(),
  /** Where it is; empty when the user didn't say. */
  link: postedLinkSchema.default(''),
  /** Which highlight it was, by its story: Claude can make another in its place. */
  story: z.string().optional(),
});
export type Posted = Omit<z.infer<typeof postedSchema>, 'story'>;

/** Which video the texts of a kit are for. One the app doesn't know, from a kit made elsewhere, goes by its file. */
export const videoOf = (kit: Pick<Kit, 'pieces' | 'videos'>, file: string): string =>
  kit.pieces[0]?.file === file ? FILM : (kit.videos.find((x) => x.text === file)?.of ?? file);

/** `publish/posted.json`, which every app that posts or keeps marks shares (ADR 0029). Each mark is read on its own. */
export const POSTED_FORMAT = 'posted/1';
export const postedFileSchema = z.looseObject({
  schema: z.literal(POSTED_FORMAT),
  posted: z.record(z.string(), z.record(z.string(), z.unknown())),
});
/** One video on one site. `of` and `story` are this app's: which video of the flight it was, as the texts may outlive it. */
export const postedMarkSchema = z.looseObject({
  at: z.iso.datetime({ offset: true }),
  url: z.string().refine(isWebLink).optional(),
  of: z.string().optional(),
  story: z.string().optional(),
});
