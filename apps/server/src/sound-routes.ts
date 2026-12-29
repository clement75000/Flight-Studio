import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  cameraOf,
  effectsSchema,
  filmSeconds,
  highlightSchema,
  LEVELS,
  MAX_MUSIC_BYTES,
  narrationSchema,
  shortsSchema,
  termsSchema,
} from '@flight-studio/core';
import { parse, type Events, type Parts } from './http';
import { Refused } from './refused';
import { OWN_FOLDERS } from './sound';

/** What is made around a cut. The music of a film: what to choose from, the choice, and the user's own files. */
export function soundRoutes(app: FastifyInstance, p: Parts, events: Events): void {
  const { flights, jobs, landing, storage, studio } = p;
  const { sound } = studio;
  const at = z.object({ id: z.string() });
  // A file arrives as it is and goes straight to the disk.
  app.addContentTypeParser('application/octet-stream', (_q, body, done) => {
    done(null, body);
  });

  app.get('/api/flights/:id/sound', (q) => sound.view(parse(at, q.params).id));
  app.put('/api/flights/:id/sound', (q) => {
    const { id } = parse(at, q.params);
    sound.choose(
      id,
      parse(
        z.object({
          on: z.record(z.string().max(400), z.boolean()).optional(),
          level: z.enum(LEVELS).optional(),
          terms: z.record(z.string().max(400), termsSchema).optional(),
        }),
        q.body,
      ),
    );
    events.send(id);
    landing.fitMusic(id).catch(() => {});
    return { ok: true };
  });
  app.post('/api/flights/:id/sound/fit', (q) => {
    const { id } = parse(at, q.params);
    const { text } = parse(z.object({ text: z.string().trim().max(2000).default('') }), q.body);
    return landing.fit(id, text);
  });
  app.post('/api/flights/:id/music', { bodyLimit: MAX_MUSIC_BYTES }, async (q) => {
    const { id } = parse(at, q.params);
    const { name, kind } = parse(
      z.object({ name: z.string().min(1).max(300), kind: z.enum(OWN_FOLDERS) }),
      q.query,
    );
    if (q.headers['content-type'] !== 'application/octet-stream')
      throw new Refused(415, 'Send the sound as a file.');
    const track = await sound.add(id, name, q.body as Readable, kind);
    events.send(id);
    return { id: track };
  });
  const { effects, narration, shortFilms, highlights } = studio;
  app.delete('/api/flights/:id/music', async (q) => {
    const { id } = parse(at, q.params);
    const { file } = parse(z.object({ file: z.string().min(1).max(400) }), q.query);
    try {
      await storage.removeOne(id, sound.ownFile(id, file));
      if (file.startsWith('effects/')) effects.forget(id, file.slice('effects/'.length));
      else sound.forget(id, file);
    } finally {
      events.send(id);
    }
    return { ok: true };
  });
  app.get('/api/flights/:id/shorts', (q) => shortFilms.view(parse(at, q.params).id));
  app.put('/api/flights/:id/shorts', (q) => {
    const { id } = parse(at, q.params);
    shortFilms.save(id, parse(shortsSchema, q.body));
    events.send(id);
    return { ok: true };
  });
  app.get('/api/flights/:id/highlight', (q) => highlights.view(parse(at, q.params).id));
  app.put('/api/flights/:id/highlight', (q) => {
    const { id } = parse(at, q.params);
    highlights.save(id, parse(highlightSchema, q.body));
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/highlight/make', (q) => {
    const { id } = parse(at, q.params);
    flights.folder(id);
    return jobs.add(id, 'short', (s) => studio.renderHighlight(id, s));
  });
  app.delete('/api/flights/:id/shorts/:short', (q) => {
    const { id, short } = parse(at.extend({ short: z.string() }), q.params);
    if (jobs.list.some((j) => j.flight === id && j.kind === 'short' && j.state === 'running'))
      throw new Refused(409, 'A Short is being made. Let it finish, or stop it.');
    studio.kit.leaveShort(id, short);
    shortFilms.remove(id, short);
    studio.withoutShort(id, short);
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/shorts/make', (q) => {
    const { id } = parse(at, q.params);
    const { which } = parse(z.object({ which: z.array(z.string()).min(1).max(30) }), q.body);
    flights.folder(id);
    return jobs.add(id, 'short', (s) => shortFilms.render(id, which, s));
  });
  app.get('/api/flights/:id/effects', (q) => effects.view(parse(at, q.params).id));
  app.put('/api/flights/:id/effects', (q) => {
    const { id } = parse(at, q.params);
    effects.change(id, parse(effectsSchema, q.body));
    events.send(id);
    landing.placeSounds(id).catch(() => {});
    return { ok: true };
  });
  app.post('/api/flights/:id/effects/place', (q) => {
    const { id } = parse(at, q.params);
    const { text, again } = parse(
      z.object({
        text: z.string().trim().max(2000).default(''),
        again: z.boolean().default(false),
      }),
      q.body,
    );
    return landing.place(id, text, again);
  });
  app.get('/api/flights/:id/narration', (q) => narration.view(parse(at, q.params).id));
  app.put('/api/flights/:id/narration', (q) => {
    const { id } = parse(at, q.params);
    narration.save(id, parse(narrationSchema, q.body));
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/narration/decide', (q) => {
    const { id } = parse(at, q.params);
    narration.decide(id, parse(z.object({ accept: z.boolean() }), q.body).accept);
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/voice', (q) => {
    const { id } = parse(at, q.params);
    flights.folder(id);
    return jobs.add(id, 'voice', (s) => narration.speak(id, s));
  });
  app.post('/api/flights/:id/samples', (q) => {
    const { id } = parse(at, q.params);
    flights.folder(id);
    return jobs.add(id, 'samples', (s) => sound.samples(id, s));
  });
  app.post('/api/flights/:id/search', (q) => {
    const { id } = parse(at, q.params);
    const { text } = parse(z.object({ text: z.string().trim().min(2).max(120) }), q.body);
    const cut = flights.cut(id);
    const seconds = cut ? filmSeconds(cut, cameraOf(flights.takes(id))) : 120;
    return jobs.add(id, 'search', (s) => sound.search(id, text, seconds, s));
  });
}
