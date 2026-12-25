import { createHash, randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RemoteView } from '@flight-studio/core';
import { readJson, writeWhole, type Config } from './config';
import type { Director } from './director';
import { base, Events, liveRoutes, parse, webFiles } from './http';
import type { Recordings } from './recording';
import { Refused, said } from './refused';

const COOKIE = 'flight_studio_remote';
const CODE_MS = 10 * 60_000;
const TRIES = 5;
const PRIVATE =
  /^(::ffff:)?(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)\d+\.\d+(\.\d+)?$/;
const devicesSchema = z.array(
  z.object({ id: z.string(), name: z.string(), at: z.number(), hash: z.string() }),
);
type Device = z.infer<typeof devicesSchema>[number];
const digest = (t: string) => createHash('sha256').update(t).digest('hex');
const nameOf = (agent: string) =>
  /iPad/.test(agent)
    ? 'iPad'
    : /iPhone/.test(agent)
      ? 'iPhone'
      : /Android/.test(agent)
        ? /Mobile/.test(agent)
          ? 'Android phone'
          : 'Android tablet'
        : 'Computer or tablet';

/**
 * The recording page for a phone or tablet, on a door of its own. The main server never leaves this computer;
 * this one is off until it is turned on, answers only this network, and knows nothing but the live recording.
 */
export class Remote {
  readonly events = new Events();
  private app: FastifyInstance | null = null;
  private code: { text: string; until: number; tries: number } | null = null;
  private problem = '';
  private turn: Promise<void> = Promise.resolve();
  constructor(
    private readonly config: Config,
    private readonly recordings: Recordings,
    private readonly director: Director,
    private readonly web: string,
    readonly port: number,
  ) {}

  /** Opens or closes the door, as the settings say. */
  apply(): Promise<void> {
    this.turn = this.turn.then(async () => {
      const on = this.config.settings.remote;
      if (on === (this.app !== null)) return;
      this.problem = '';
      if (!on) {
        await this.shut();
        return;
      }
      let app: FastifyInstance | null = null;
      // Whatever goes wrong here is told in Settings: it never stops the app.
      try {
        app = await this.make();
        await app.listen({ host: this.config.mock ? '127.0.0.1' : '0.0.0.0', port: this.port });
        this.app = app;
      } catch (e) {
        await app?.close();
        this.problem = `The page for your phone or tablet could not be opened: ${said(e)}`;
      }
    });
    return this.turn;
  }
  private async shut(): Promise<void> {
    this.code = null;
    this.events.close();
    await this.app?.close();
    this.app = null;
  }
  async close(): Promise<void> {
    await this.turn;
    await this.shut();
  }

  view(): RemoteView {
    if (this.code && Date.now() > this.code.until) this.code = null;
    return {
      on: this.app !== null,
      addresses: this.addresses().map((a) => `http://${a}:${this.port}`),
      code: this.code && { text: this.code.text, until: this.code.until },
      devices: this.devices.map(({ id, name, at }) => ({ id, name, at })),
      problem: this.problem,
    };
  }
  newCode(): void {
    if (!this.app) throw new Refused(409, 'Turn on the phone or tablet remote first.');
    this.code = {
      text: String(randomInt(1_000_000)).padStart(6, '0'),
      until: Date.now() + CODE_MS,
      tries: TRIES,
    };
  }
  forget(id: string): void {
    this.devices = this.devices.filter((d) => d.id !== id);
    this.events.close(); // each page asks again, and this one is refused
  }

  private get file(): string {
    return join(this.config.data, 'devices.json');
  }
  private get devices(): Device[] {
    const r = devicesSchema.safeParse(readJson(this.file));
    return r.success ? r.data : [];
  }
  private set devices(list: Device[]) {
    writeWhole(this.file, JSON.stringify(list, null, 2));
  }
  /** This computer's own addresses, the likeliest first: virtual networks last. */
  private addresses(): string[] {
    if (this.config.mock) return ['127.0.0.1'];
    return Object.entries(networkInterfaces())
      .flatMap(([name, list]) =>
        (list ?? [])
          .filter((a) => a.family === 'IPv4' && !a.internal && PRIVATE.test(a.address))
          .map((a) => ({ a: a.address, last: /virtual|vethernet|wsl|docker|vpn|tap/i.test(name) })),
      )
      .sort((x, y) => Number(x.last) - Number(y.last))
      .map((x) => x.a);
  }

  /** The server without its port, for tests. */
  async make(): Promise<FastifyInstance> {
    const app = base();
    const known = (cookie: string | undefined) => {
      const token = (cookie ?? '')
        .split(/;\s*/)
        .find((c) => c.startsWith(`${COOKIE}=`))
        ?.slice(COOKIE.length + 1);
      return token !== undefined && this.devices.some((d) => d.hash === digest(token));
    };
    app.addHook('onRequest', async (q, r) => {
      const host = q.headers.host ?? '';
      if (!PRIVATE.test(q.ip) || !this.addresses().some((a) => host === `${a}:${this.port}`))
        return r.code(403).send({ error: 'Open this page by the address Flight-Studio shows.' });
      if (q.method !== 'GET' && q.headers.origin !== `http://${host}`)
        return r.code(403).send({ error: 'This request came from another page.' });
      if (q.url === '/') return r.redirect('/remote');
      // By the route that was found, not by the address: that can be spelled in many ways.
      const route = q.routeOptions.url ?? '';
      if (route.startsWith('/api') && route !== '/api/pair' && !known(q.headers.cookie))
        return r.code(401).send({ error: 'This device is not paired.' });
    });
    app.post('/api/pair', (q, r) => {
      const given = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), q.body).code;
      const c = this.view().code && this.code;
      if (!c) throw new Refused(409, 'Ask for a code in Flight-Studio first, under Settings.');
      if (given !== c.text) {
        if (--c.tries <= 0) this.code = null;
        throw new Refused(
          422,
          this.code
            ? 'That is not the code.'
            : 'That is not the code, and it no longer works. Ask for a new one.',
        );
      }
      this.code = null; // each code lets one device in
      const token = randomBytes(24).toString('hex');
      this.devices = [
        ...this.devices,
        {
          id: randomBytes(6).toString('hex'),
          name: nameOf(q.headers['user-agent'] ?? ''),
          at: Date.now(),
          hash: digest(token),
        },
      ];
      return r
        .header(
          'set-cookie',
          `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`,
        )
        .send({ ok: true });
    });
    liveRoutes(app, this.recordings, this.director, this.events);
    await webFiles(app, this.web, (url) => url.split('?')[0] === '/remote');
    return app;
  }
}
