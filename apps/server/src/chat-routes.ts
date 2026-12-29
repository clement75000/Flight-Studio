import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHAT_TEXT, LOOKING, PERMITS, type ChatKind, type Looking } from '@flight-studio/core';
import { NEXT } from './chats';
import { parse, type Parts } from './http';
import { setUpAsked } from './setup';

export type AskedKind = Exclude<ChatKind, 'plan' | 'question'>;
/** What a button asks, as the user would say it: the whole request is kept beside it. */
export const FIRST_WORDS: Record<AskedKind, (words: string) => { title: string; text: string }> = {
  cut: (w) => ({ title: 'First cut', text: `Make a first cut.${w ? `\n\n${w}` : ''}` }),
  note: (w) => ({ title: w, text: w }),
  critic: () => ({ title: 'The critic', text: 'Watch the cut as a critic, and say what to fix.' }),
  style: () => ({
    title: 'Your house style',
    text: 'Look at what I asked for, accepted and rejected here, and remember it for my next films.',
  }),
  music: (w) => ({ title: 'Music', text: `What music fits this film?${w ? `\n\n${w}` : ''}` }),
  highlight: (w) => ({
    title: 'Highlight',
    text: `Make a highlight of this flight.${w ? `\n\n${w}` : ''}`,
  }),
  shorts: (w) => ({ title: 'Shorts', text: `Make Shorts from this flight.${w ? `\n\n${w}` : ''}` }),
  effects: (w) => ({
    title: 'Sound effects',
    text: `Say which sounds would help this film.${w ? `\n\n${w}` : ''}`,
  }),
  narrate: (w) => ({
    title: 'Narration',
    text: `Write what a voice says over this film.${w ? `\n\n${w}` : ''}`,
  }),
  opener: (w) => ({
    title: 'Opening',
    text: `Choose shots for an opening on a map and an end screen.${w ? `\n\n${w}` : ''}`,
  }),
  charts: () => ({
    title: 'Charts',
    text: 'Find the charts of this flight, and draw the route on them.',
  }),
  publish: () => ({ title: 'Publish kit', text: 'Make the publish kit for the finished videos.' }),
};
/** What is said for a kit that only gets the videos it doesn't have yet. */
export const ADD_WORDS = {
  title: 'Publish kit',
  text: 'Add the new videos to the publish kit.',
};

/** Reading conversations, answering in them and asking new questions. Only on this computer's own server. */
export function chatRoutes(app: FastifyInstance, p: Parts): void {
  const { chats, jobs, studio } = p;
  const flight = z.object({ id: z.string() });
  const one = flight.extend({ chat: z.string() });
  const words = z.object({
    text: z.string().trim().min(1).max(CHAT_TEXT),
    /** Starts a new session from what was said, when Claude Code no longer has the old one. */
    fresh: z.boolean().default(false),
    /** The page it is written on, when that is about a film beside the film. */
    looking: z.enum(LOOKING).nullable().default(null),
  });
  const reply = (id: string, chat: string, fresh: boolean, looking: Looking | null) =>
    jobs.add(
      id,
      'chat',
      (s) =>
        chats.turn(id, chat, s, async (t) => {
          setUpAsked(p, await studio.reply(id, chat, chats, fresh, looking, s, t), t);
        }),
      chat,
    );

  app.get('/api/flights/:id/chats', (q) =>
    chats.list(parse(flight, q.params).id, (chat) => jobs.talking(chat)),
  );
  app.get('/api/flights/:id/chats/:chat', (q) => {
    const { id, chat } = parse(one, q.params);
    return chats.view(id, chat, jobs.talking(chat));
  });
  app.get('/api/flights/:id/chats/:chat/request/:n', (q) => {
    const { id, chat, n } = parse(one.extend({ n: z.coerce.number().int().min(0) }), q.params);
    return { text: chats.prompt(id, chat, n) };
  });
  app.post('/api/flights/:id/chats', (q) => {
    const { id } = parse(flight, q.params);
    const { text, looking } = parse(words, q.body);
    // A question is about footage. Before the flight there is only the plan.
    if (id === NEXT) p.flights.folder(id);
    return reply(id, chats.open(id, 'question', text, text), true, looking);
  });
  app.post('/api/flights/:id/chats/:chat/reply', (q) => {
    const { id, chat } = parse(one, q.params);
    const { text, fresh, looking } = parse(words, q.body);
    jobs.check(id, 'chat', chat);
    chats.ask(id, chat, text);
    return reply(id, chat, fresh, looking);
  });
  app.post('/api/flights/:id/chats/:chat/permit', (q) => {
    const { id, chat } = parse(one, q.params);
    const { question, how } = parse(
      z.object({ question: z.string(), how: z.enum(PERMITS) }),
      q.body,
    );
    chats.permit(id, chat, question, how);
    return { ok: true };
  });
}
