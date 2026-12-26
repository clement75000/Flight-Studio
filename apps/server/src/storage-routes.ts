import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, type Events } from './http';
import type { Storage } from './storage';

const at = z.object({ id: z.string() });

/** What flights take on the disk. Paired devices have these too, and are asked the same before anything goes (ADR 0009). */
export function storageRoutes(app: FastifyInstance, storage: Storage, events: Events): void {
  app.get('/api/storage', () => storage.view());
  app.post('/api/storage/opening', (q) => {
    const b = parse(
      z.object({
        path: z.string().min(1),
        takes: z.array(z.string()),
        cut: z.boolean().default(false),
      }),
      q.body,
    );
    return storage.opening(b.path, b.takes, b.cut);
  });
  app.get('/api/flights/:id/free', (q) => storage.freePlan(parse(at, q.params).id));
  app.post('/api/flights/:id/free', async (q) => {
    const { id } = parse(at, q.params);
    try {
      return await storage.free(id, parse(z.object({ stamp: z.string() }), q.body).stamp);
    } finally {
      events.send(id);
    }
  });
  app.get('/api/flights/:id/delete', (q) => storage.deletePlan(parse(at, q.params).id));
  app.post('/api/flights/:id/delete', async (q) => {
    const { id } = parse(at, q.params);
    const agreed = z.object({
      onlyCopy: z.boolean().default(false),
      forGood: z.boolean().default(false),
    });
    try {
      return await storage.remove(id, parse(agreed, q.body));
    } finally {
      events.send(id);
    }
  });
}
