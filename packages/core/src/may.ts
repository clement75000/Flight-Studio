import { z } from 'zod';

/** What Claude is asked to do. Each request is a conversation of one of these kinds. */
export const CHAT_KINDS = [
  'plan',
  'cut',
  'note',
  'critic',
  'publish',
  'question',
  'style',
  'music',
  'narrate',
  'effects',
  'shorts',
  'highlight',
  'charts',
] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

/** '' leaves the choice to Claude Code. */
export const MODELS = ['', 'opus', 'sonnet', 'haiku', 'fable'] as const;
/** How hard Claude thinks. A model without one of these takes the nearest below it. */
export const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const thinkingSchema = z.object({
  model: z.enum(MODELS).default(''),
  effort: z.enum(EFFORTS).default(''),
});
export type Thinking = z.infer<typeof thinkingSchema>;
/** What was chosen for one kind of work alone. */
export const workSchema = z.partialRecord(z.enum(CHAT_KINDS), thinkingSchema);

/** The model and the effort for a kind of work: its own, or else the ones for everything. */
export function thinkingFor(
  s: Thinking & { readonly work: z.infer<typeof workSchema> },
  kind: ChatKind,
): Thinking {
  const own = s.work[kind];
  return { model: own?.model || s.model, effort: own?.effort || s.effort };
}
