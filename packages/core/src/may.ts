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
  'opener',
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

/** What Claude may do in a conversation beyond its pictures, the log and the cut. Each is the user's to choose. */
export const ABILITIES = ['web', 'flight', 'install'] as const;
export type Ability = (typeof ABILITIES)[number];
export const GRANTS = ['off', 'ask', 'on'] as const;
export type Grant = (typeof GRANTS)[number];
export const abilitiesSchema = z.object({
  /** Search the web and read pages. Off also stops the search for charts. */
  web: z.enum(GRANTS).default('on'),
  /** Read any file of the flight the conversation is about. */
  flight: z.enum(GRANTS).default('ask'),
  /** Have the app install a part that is missing. */
  install: z.enum(GRANTS).default('on'),
});
export type Abilities = z.infer<typeof abilitiesSchema>;
/** How the user answers when Claude asks: this one, everything like it until it has answered, or no. */
export const PERMITS = ['once', 'answer', 'refused'] as const;
export type Permit = (typeof PERMITS)[number];
