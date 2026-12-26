import { z } from 'zod';

/** Where Claude puts choices on the table (ADR 0009): which film, what to change, how to present it. */
export const IDEA_STEPS = ['story', 'change', 'publish'] as const;
export type IdeaStep = (typeof IDEA_STEPS)[number];

export const ideaSchema = z.object({ title: z.string().min(1), pitch: z.string().min(1) });
export type Idea = z.infer<typeof ideaSchema>;
/** Fewer than three is no choice: Claude is asked again by its own program. */
export const ideasAnswerSchema = z.object({ ideas: z.array(ideaSchema).min(3).max(4) });

export type Ideas = Readonly<Partial<Record<IdeaStep, readonly Idea[]>>>;
/** The file may be damaged or come from elsewhere: what can't be read is no idea. */
export const readIdeas = (data: unknown): Ideas => {
  const list = z.array(ideaSchema).max(4).catch([]);
  const r = z.partialRecord(z.enum(IDEA_STEPS), list).safeParse(data);
  return r.success ? r.data : {};
};

/** What is asked for: the idea that was picked, the user's own words, or both. */
export const askFor = (idea: Idea | null, own: string): string =>
  [idea && `${idea.title}: ${idea.pitch}`, own.trim()].filter(Boolean).join('\n\n');
