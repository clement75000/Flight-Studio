import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHART_KINDS, flownSchema, MAX_CHART_BYTES } from '@flight-studio/core';
import { parse, type Events, type Parts } from './http';
import { Refused } from './refused';

const BUSY = 'The charts are being looked for. Let it finish, or stop it.';

/** The charts of a flight, and the user's ChartFox account. The parser for files is the sound's. */
export function chartRoutes(app: FastifyInstance, p: Parts, events: Events, onPc: boolean): void {
  const { chartFox, jobs, landing, recordings, studio } = p;
  const { charts } = studio;
  const at = z.object({ id: z.string() });
  const free = (id: string) => {
    if (jobs.list.some((j) => j.flight === id && j.kind === 'charts' && j.state === 'running'))
      throw new Refused(409, BUSY);
    return id;
  };
  app.get('/api/flights/:id/charts', (q) => {
    const { id } = parse(at, q.params);
    // An open page asks again and again, so files put in the folder are seen here.
    if (!recordings.on) landing.takeCharts(id).catch(() => {});
    return charts.view(id);
  });
  app.put('/api/flights/:id/charts', (q) => {
    const id = free(parse(at, q.params).id);
    const flown = flownSchema.safeParse((q.body as { flown?: unknown } | null)?.flown);
    if (!flown.success)
      throw new Refused(
        422,
        'An airport has four letters, such as LPMA. A runway has a number up to 36, and a letter if it has one, such as 07 or 23L.',
      );
    charts.correct(id, flown.data);
    events.send(id);
    return { ok: true };
  });
  app.delete('/api/flights/:id/charts/:chart', (q) => {
    const { id, chart } = parse(at.extend({ chart: z.string() }), q.params);
    charts.remove(free(id), chart);
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/charts', { bodyLimit: MAX_CHART_BYTES }, async (q, r) => {
    const id = free(parse(at, q.params).id);
    const o = parse(
      z.object({
        name: z.string().min(1).max(300),
        kind: z.enum(CHART_KINDS),
        instead: z.string().default(''),
      }),
      q.query,
    );
    if (q.headers['content-type'] !== 'application/octet-stream')
      throw new Refused(415, 'Send the chart as a file.');
    if (recordings.on)
      throw new Refused(409, 'A flight is being recorded. Add the chart when it has ended.');
    const gone = new AbortController();
    r.raw.on('close', () => {
      gone.abort();
    });
    await charts.add(id, o, q.body as Readable, gone.signal);
    events.send(id);
    return { ok: true };
  });

  app.get('/api/chartfox', () => chartFox.view());
  app.get('/api/flights/:id/chartfox', (q) =>
    chartFox.viewing(charts.kept(parse(at, q.params).id).flown),
  );
  app.get('/api/chartfox/chart/:id', async (q, r) => {
    if (recordings.on)
      throw new Refused(409, 'A flight is being recorded. Look at charts when it has ended.');
    const { root, file } = await chartFox.picture(parse(at, q.params).id);
    return r.type('image/png').sendFile(file, root, { cacheControl: false });
  });
  app.post('/api/chartfox/connect', async () => {
    const v = await chartFox.connect(onPc);
    events.send('state');
    return v;
  });
  // What a paired device pastes: ChartFox's answer can't reach the PC by itself from there (ADR 0018).
  app.post('/api/chartfox/answer', (q) =>
    chartFox.answer(parse(z.object({ address: z.string().max(10_000) }), q.body).address),
  );
  app.put('/api/chartfox/client', async (q) => {
    const text = z.string().max(1000);
    const { client, secret } = parse(z.object({ client: text, secret: text.optional() }), q.body);
    const v = await chartFox.useClient(client, secret);
    events.send('state');
    return v;
  });
  app.delete('/api/chartfox/client', () => {
    chartFox.forgetClient();
    events.send('state');
    return chartFox.view();
  });
  app.delete('/api/chartfox', () => {
    chartFox.disconnect();
    events.send('state');
    return chartFox.view();
  });
}
