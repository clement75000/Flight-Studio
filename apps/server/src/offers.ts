import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IDEA_STEPS, type IdeaStep, type Job } from '@flight-studio/core';
import { parse, type Parts } from './http';
import type { Usage } from './usage';

const TITLES: Record<IdeaStep, string> = {
  story: 'Ideas for the film',
  change: 'Ideas for the cut',
  publish: 'Ideas for publishing',
};
const WORDS: Record<IdeaStep, string> = {
  story: 'Which films could this flight become?',
  change: 'What could be done to the cut next?',
  publish: 'How could this film be presented?',
};

/**
 * Claude's ideas for each step (ADR 0009). They are asked for by a button, and by the studio itself when the step
 * before is done, unless the user turned that off.
 */
export function offerRoutes(app: FastifyInstance, p: Parts, usage: Usage): void {
  const { chats, config, flights, jobs, links, studio } = p;
  const look = (id: string, step: IdeaStep, words: string): Job => {
    jobs.check(id, 'ideas');
    const chat = chats.open(
      id,
      'ideas',
      TITLES[step],
      [WORDS[step], words].filter(Boolean).join('\n\n'),
    );
    return jobs.add(
      id,
      'ideas',
      (s) => chats.turn(id, chat, s, (t) => studio.ideas(id, step, words, s, t)),
      chat,
    );
  };
  app.post('/api/flights/:id/ideas/:step', (q) => {
    const { id, step } = parse(z.object({ id: z.string(), step: z.enum(IDEA_STEPS) }), q.params);
    const { text } = parse(z.object({ text: z.string().trim().max(2000).default('') }), q.body);
    flights.folder(id);
    return look(id, step, text);
  });

  /** What is offered next, once this work is done. */
  const next = (job: Job): IdeaStep | null => {
    const v = flights.view(job.flight);
    switch (job.kind) {
      case 'prepare':
      case 'import':
        return v.stage === 'ready' && !v.ideas.story?.length ? 'story' : null;
      case 'cut':
        return 'change';
      case 'render':
        return v.stage === 'rendered' && !v.ideas.publish?.length ? 'publish' : null;
      default:
        return null;
    }
  };
  jobs.done = (job) => {
    // Nobody asked for these, so they are only made when they can be, and stay within the user's own amount.
    if (!config.settings.ideas || !config.claudeFound) return;
    if (['missing', 'signed-out'].includes(links.view.claude)) return;
    const { cost, warnAt } = usage.usual().month;
    if (warnAt !== null && cost >= warnAt) return;
    // Something the user asked for comes first, and may change what there is to offer.
    if (jobs.waiting(job.flight)) return;
    const step = next(job);
    if (step) look(job.flight, step, '');
  };
}
