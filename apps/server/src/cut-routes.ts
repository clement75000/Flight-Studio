import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { bringCut, originCut, originView, putBack, setBrought } from './bring-cut';
import { parse, type Events, type Parts } from './http';
import { Refused } from './refused';
import { checkAlong } from './room';

/** The cut in the folder a flight was opened from: look at it, bring it in, take that back. */
export function cutRoutes(
  app: FastifyInstance,
  { config, flights, jobs, landing }: Parts,
  events: Events,
): void {
  const at = z.object({ id: z.string() });
  const base = '/api/flights/:id/origin-cut';
  app.get(base, (q) => originView(flights, parse(at, q.params).id));

  app.post(base, async (q) => {
    const { id } = parse(at, q.params);
    const b = parse(
      z.object({ revision: z.string(), replace: z.boolean().default(false) }),
      q.body,
    );
    // Claude would write its own cut over it, or propose changes to clips that are gone.
    for (const kind of ['cut', 'note', 'critic', 'import'] as const) jobs.check(id, kind);
    const from = await originCut(flights, id);
    if (from === null)
      throw new Refused(404, 'There is no cut in the folder this flight came from.');
    if (typeof from === 'string') throw new Refused(422, from);
    if (flights.revision(id) && !b.replace)
      throw new Refused(409, 'This flight already has a cut.');
    let takes: string[] = [];
    try {
      takes = flights.inspect(from.folder).takes.map((t) => t.name);
    } catch {
      /* its footage is gone: the cut may still be good */
    }
    const here = flights.marks(id).map((m) => m.step);
    await checkAlong(config, from, [...takes, ...here]);
    // Checked again: other requests went on meanwhile.
    for (const kind of ['cut', 'note', 'critic', 'import'] as const) jobs.check(id, kind);
    bringCut(flights, id, from, takes, b.revision);
    // Prepares what came along, then asks the edit engine.
    jobs.add(id, 'import', (s) => landing.prepare(id, s));
    events.send(id);
    return { ok: true };
  });
  app.post(`${base}/back`, (q) => {
    const { id } = parse(at, q.params);
    const { revision } = parse(z.object({ revision: z.string() }), q.body);
    for (const kind of ['cut', 'note', 'critic'] as const) jobs.check(id, kind);
    putBack(flights, id, revision);
    events.send(id);
    return { ok: true };
  });
  app.post(`${base}/seen`, (q) => {
    const { id } = parse(at, q.params);
    setBrought(flights.folder(id), { seen: true });
    events.send(id);
    return { ok: true };
  });
}
