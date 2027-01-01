import { z } from 'zod';
import { copyPart, type CopyPart, type CopyPiece, holesOf, type KitChoices, tagCount } from './kit';

/**
 * `publish/<id>.json`: one finished video and everything needed to post it, in the format Flight-Studio, Sim-Pilot and
 * Shorts-Studio share (ADR 0029). The studio skill owns it: `references/publish-schema/video.schema.json`. What is said
 * here is the same, and both are tested with the same examples. Fields nobody knows are kept.
 */
const name = (folder: string, endings: string) =>
  z.string().regex(new RegExp(`^${folder}/[A-Za-z0-9_.-]+\\.(${endings})$`));
const language = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/);
/** As JSON Schema counts: an emoji is one. */
const upTo = (most: number) => (s: string) => s.length > 0 && Array.from(s).length <= most;
const line = z
  .string()
  .regex(/^[^<>\r\n]+$/)
  .refine(upTo(100), 'needs 1 to 100 characters');
const picture = name('miniatures', 'jpg|png');
const post = z.looseObject({
  caption: z.string().refine(upTo(2200), 'needs 1 to 2200 characters'),
});
const platform = z.enum(['youtube', 'tiktok', 'instagram', 'facebook']);
const once = (list: readonly string[]) => new Set(list).size === list.length;
const ONCE = 'names one twice';

const CATEGORIES = [
  ...(['FILM_ANIMATION', 'AUTOS_VEHICLES', 'MUSIC', 'PETS_ANIMALS', 'SPORTS'] as const),
  ...(['TRAVEL_EVENTS', 'GAMING', 'PEOPLE_BLOGS', 'COMEDY', 'ENTERTAINMENT'] as const),
  ...(['NEWS_POLITICS', 'HOWTO_STYLE', 'EDUCATION', 'SCIENCE_TECHNOLOGY'] as const),
  'NONPROFITS_ACTIVISM',
] as const;
const PREFIX = { video: 'youtube', highlight: 'highlight', short: 'short' } as const;
const CAPTIONS = {
  tiktok: 'TikTok',
  instagram: 'Instagram Reels',
  facebook: 'Facebook Reels',
} as const;
const captioned = ['tiktok', 'instagram', 'facebook'] as const;
const LONGEST_SHORT_S = 180;
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

export const publishSchema = z
  .looseObject({
    schema: z.literal('publish/1'),
    id: z.string().regex(/^(youtube|highlight|short)-[a-z0-9_-]+$/),
    source: z.looseObject({ app: z.string().regex(/^[a-z0-9-]+$/), project: z.string().min(1) }),
    kind: z.enum(['video', 'highlight', 'short']),
    language,
    video: z.looseObject({
      file: name('videos', 'mp4|mov'),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      seconds: z.number().positive(),
      width: z.int().min(1),
      height: z.int().min(1),
      subtitles: z.array(z.looseObject({ language, file: name('videos', 'srt|vtt') })).optional(),
    }),
    pictures: z.looseObject({
      pick: picture.nullable(),
      all: z.array(picture).refine(once, ONCE),
    }),
    youtube: z.looseObject({
      title: line,
      titles: z.array(line).min(1).refine(once, ONCE),
      description: z
        .string()
        .regex(/^[^<>]+$/)
        .refine(upTo(5000), 'needs 1 to 5000 characters')
        // Such a line would end the text early in the file made from it.
        .refine(
          (s) => !/^(\s*([-*_])(\s*\2){2,}\s*|#{1,6}\s.*)$/m.test(s),
          'has a Markdown line, which YouTube shows as it is',
        ),
      tags: z
        .array(z.string().regex(/^[^<>,\r\n]+$/))
        .refine(once, ONCE)
        .refine((tags) => tagCount(tags.join(',')) <= 500, 'has more than 500 characters'),
      category: z.enum(CATEGORIES),
      madeForKids: z.boolean(),
      isAiGeneratedContent: z.boolean(),
    }),
    tiktok: post.optional(),
    instagram: post.optional(),
    facebook: post.optional(),
    posts: z
      .array(
        z.looseObject({
          where: z.string().regex(/^[^#\r\n]+$/),
          title: z
            .string()
            .regex(/^[^\r\n]+$/)
            .refine(upTo(300), 'needs 1 to 300 characters')
            .optional(),
          text: z.string().min(1),
        }),
      )
      .optional(),
    rights: z.looseObject({
      platforms: z.array(platform).min(1).refine(once, ONCE),
      credits: z.array(z.string().min(1)),
    }),
    notes: z.string().optional(),
  })
  .superRefine((x, ctx) => {
    const wrong = (path: string[], message: string) => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    const { id, kind, video, pictures, youtube, rights } = x;
    if (!id.startsWith(`${PREFIX[kind]}-`)) wrong(['id'], `must begin with ${PREFIX[kind]}-`);
    if (kind === 'short' && (video.width > video.height || video.seconds > LONGEST_SHORT_S))
      wrong(
        ['video'],
        `of a Short must be upright or square, and ${LONGEST_SHORT_S} seconds at most`,
      );
    if (pictures.pick === null ? pictures.all.length : !pictures.all.includes(pictures.pick))
      wrong(['pictures', 'pick'], 'must be one of pictures.all');
    for (const p of ['youtube', ...captioned] as const)
      if (x[p] && !rights.platforms.includes(p))
        wrong([p], 'has words, but rights.platforms does not allow it');
    for (const credit of rights.credits)
      if (!credit.split('\n').every((l) => flat(youtube.description).includes(flat(l))))
        wrong(['youtube', 'description'], `lacks the credit “${flat(credit)}”`);
  });
export type PublishVideo = z.infer<typeof publishSchema>;

/** Reads `<id>.json`. `stem`: its name without the ending. What is wrong with it is in `fault`. */
export function readPublish(
  stem: string,
  found: unknown,
): { readonly video: PublishVideo } | { readonly fault: string } {
  const r = publishSchema.safeParse(found);
  if (r.success)
    return r.data.id === stem ? { video: r.data } : { fault: `id is ${r.data.id}, not ${stem}` };
  const [first] = r.error.issues;
  return { fault: [first?.path.join('.'), first?.message].filter(Boolean).join(': ') };
}

/** Whether a title can be the one to post. One that is too long is the user's to shorten. */
export const isTitle = (title: string): boolean => line.safeParse(title).success;
export const isPicture = (file: string): boolean => picture.safeParse(file).success;
/** The name a video goes by in `posted.json`; null for texts that are not about one video, as in `social.md`. */
export const idOf = (file: string): string | null => {
  const stem = file.replace(/\.md$/, '');
  return publishSchema.shape.id.safeParse(stem).success ? stem : null;
};

const NAMES = { youtube: 'YouTube', ...CAPTIONS };
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ');

/** What is offered from such a file: the same as from the Markdown made from it, without reading that. */
export function pieceOf(x: PublishVideo): CopyPiece {
  const { youtube: y, pictures, rights, posts = [] } = x;
  const parts: CopyPart[] = [
    ...y.titles.map((t, i) => copyPart(i ? `Title ${i + 1}` : 'Title', t)),
    copyPart('Description', y.description.trim()),
    ...(y.tags.length ? [copyPart('Tags', y.tags.join(', '))] : []),
    ...captioned.flatMap((p) => {
      const words = x[p];
      return words ? [copyPart(`${CAPTIONS[p]} caption`, words.caption)] : [];
    }),
    // Nothing else may be called a title: it would be offered as one for YouTube.
    ...posts.flatMap((p) => [
      ...(p.title ? [copyPart(`${p.where} headline`, p.title)] : []),
      copyPart(p.where.replace(/titles?/gi, 'headline'), p.text),
    ]),
  ];
  const notes = [
    [
      `- YouTube category: ${sentence(y.category)}`,
      `- Made for kids: ${y.madeForKids ? 'yes' : 'no'}`,
      `- Altered or synthetic content: ${y.isAiGeneratedContent ? 'yes' : 'no'}`,
      `- May be posted on: ${rights.platforms.map((p) => NAMES[p]).join(', ')}`,
    ].join('\n'),
    x.notes?.trim() ?? '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    file: `${x.id}.md`,
    // The first title, not the chosen one: the name of its tab stays when another is chosen.
    title: `${{ video: 'YouTube', highlight: 'Highlight', short: 'Short' }[x.kind]}: ${y.titles[0] ?? y.title}`,
    parts,
    video: x.video.file,
    pictures: pictures.all,
    pick: pictures.pick,
    notes,
    holes: holesOf([...parts.map((p) => p.text), notes].join('\n')),
  };
}

/** What is chosen in such a file, as the page keeps it. What the file can't hold, as a title that is too long, stays. */
export function choicesIn(x: PublishVideo, kept: KitChoices): KitChoices {
  const file = `${x.id}.md`;
  const { title, titles } = x.youtube;
  const { pick } = x.pictures;
  const [was, seen] = [kept.titles[file], kept.pictures[file]];
  const own = kept.own[file]?.trim();
  const mine = !titles.includes(title);
  const unfit = was !== undefined && was === own && !isTitle(was);
  return {
    ...kept,
    ...(unfit || (!was && !mine && title === titles[0])
      ? {}
      : { titles: { ...kept.titles, [file]: title } }),
    // Written by the user here or in another app: it is offered beside Claude's.
    ...(mine && !unfit ? { own: { ...kept.own, [file]: title } } : {}),
    ...(pick === null || seen === undefined || !isPicture(seen)
      ? {}
      : { pictures: { ...kept.pictures, [file]: pick } }),
  };
}

/** The title and the pictures such a file should have. `pictures`: what the kit has for it now. `claudes`: Claude's pick. */
export function chosenFor(
  x: PublishVideo,
  c: KitChoices,
  pictures: readonly string[],
  claudes: string | null,
): { title: string; pick: string | null; all: string[] } {
  const file = `${x.id}.md`;
  const { titles } = x.youtube;
  const wanted = c.titles[file];
  const offered = wanted && (titles.includes(wanted) || wanted === c.own[file]?.trim());
  const title = offered && isTitle(wanted) ? wanted : (titles[0] ?? x.youtube.title);
  const usable = pictures.filter(isPicture);
  const [pick = null] = [c.pictures[file], claudes, ...x.pictures.all, ...usable].filter(
    (f): f is string => typeof f === 'string' && usable.includes(f),
  );
  // Those it names, as long as they are there, then the user's own, which it can't know of.
  const named = x.pictures.all.filter((f) => usable.includes(f));
  const own = usable.filter((f) => isOwn(f) || f === pick);
  return { title, pick, all: [...new Set([...named, ...own])] };
}
/** A picture with the user's words: its name says so. */
export const isOwn = (file: string): boolean => /-own-\d+\.\w+$/.test(file);
