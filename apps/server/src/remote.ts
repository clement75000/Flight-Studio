import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RemoteView } from '@flight-studio/core';
import { readJson, writeWhole, type Config } from './config';
import { base, parse, reads } from './http';
import { Refused, said } from './refused';

const COOKIE = 'flight_studio_remote';
const CODE_MS = 10 * 60_000;
const TRIES = 5;
const FOLLOW_MS = 5000;
/** The pretend network: still only this computer, but not the main server's address. */
const MOCK_ADDRESS = '127.0.0.2';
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
        : /Windows/.test(agent)
          ? 'Windows computer'
          : /Macintosh/.test(agent)
            ? 'Mac or iPad' // an iPad says it is a Mac
            : 'Computer or tablet';

/**
 * The app for a laptop, phone or tablet, on doors of its own. The main server never leaves this computer: it has
 * 127.0.0.1. These have the same port on the PC's network addresses, are off until they are turned on, and answer
 * only paired devices on this network (ADR 0011).
 */
export class Remote {
  /** Event streams of paired devices, so that a removed one hears nothing more. */
  private readonly streams = new Set<ServerResponse>();
  /** The open doors, by address. Never one on every address (0.0.0.0): the main server has this port too. */
  private readonly doors = new Map<string, FastifyInstance>();
  private watch: NodeJS.Timeout | undefined;
  private code: { text: string; until: number; tries: number } | null = null;
  private problem = '';
  private turn: Promise<void> = Promise.resolve();
  constructor(
    private readonly config: Config,
    readonly port: number,
    /** Adds the app's own routes. */
    private readonly routes: (app: FastifyInstance) => Promise<void>,
  ) {}

  /** Opens or closes the doors, as the settings say. */
  apply(): Promise<void> {
    this.turn = this.turn.then(async () => {
      if (!this.config.settings.remote) {
        await this.shut();
        return;
      }
      // An address can come, go or change while this is on.
      this.watch ??= setInterval(() => void this.apply(), FOLLOW_MS).unref();
      await this.follow();
    });
    return this.turn;
  }
  /** One door on each address of this PC, and none on an address it no longer has. */
  private async follow(): Promise<void> {
    const wanted = this.addresses();
    for (const [address, door] of this.doors)
      if (!wanted.includes(address)) {
        this.doors.delete(address);
        await door.close();
      }
    let problem = '';
    for (const host of wanted) {
      if (this.doors.has(host)) continue;
      let door: FastifyInstance | null = null;
      // Whatever goes wrong here is told in Settings: it never stops the app.
      try {
        door = await this.make();
        await door.listen({ host, port: this.port });
        this.doors.set(host, door);
      } catch (e) {
        await door?.close();
        const taken = (e as NodeJS.ErrnoException).code === 'EADDRINUSE';
        problem ||= `The page for your other devices could not be opened: ${
          taken
            ? `another program uses its place on this PC (${host}, port ${this.port}). Close that program, then turn this on again.`
            : said(e)
        }`;
      }
    }
    this.problem = problem;
  }
  private async shut(): Promise<void> {
    clearInterval(this.watch);
    this.watch = undefined;
    this.code = null;
    this.problem = '';
    this.hangUp();
    const doors = [...this.doors.values()];
    this.doors.clear();
    await Promise.all(doors.map((d) => d.close()));
  }
  async close(): Promise<void> {
    clearInterval(this.watch);
    await this.turn;
    await this.shut();
  }
  /** On without a door is a PC on no network: the doors open once it is on one. */
  private get on(): boolean {
    return this.watch !== undefined && (this.doors.size > 0 || !this.problem);
  }

  view(): RemoteView {
    if (this.code && Date.now() > this.code.until) this.code = null;
    return {
      on: this.on,
      addresses: this.addresses()
        .filter((a) => this.doors.has(a))
        .map((a) => `http://${a}:${this.port}`),
      code: this.code && { text: this.code.text, until: this.code.until },
      devices: this.devices.map(({ id, name, at }) => ({ id, name, at })),
      problem: this.problem,
    };
  }
  newCode(): void {
    if (!this.on) throw new Refused(409, 'Turn on remote access first.');
    this.code = {
      text: String(randomInt(1_000_000)).padStart(6, '0'),
      until: Date.now() + CODE_MS,
      tries: TRIES,
    };
  }
  forget(id: string): void {
    this.devices = this.devices.filter((d) => d.id !== id);
    this.hangUp(); // each page asks again, and this one is refused
  }
  private hangUp(): void {
    for (const r of this.streams) r.end();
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
    if (this.config.mock) return [MOCK_ADDRESS];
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
      if (!reads(q.method) && q.headers.origin !== `http://${host}`)
        return r.code(403).send({ error: 'This request came from another page.' });
      // By the route that was found, not by the address: that can be spelled in many ways.
      const route = q.routeOptions.url ?? '';
      if (!/^\/(api|media)/.test(route) || route === '/api/pair') return;
      if (!known(q.headers.cookie))
        return r.code(401).send({ error: 'This device is not paired.', pair: true });
      if (route === '/api/events') {
        this.streams.add(r.raw);
        r.raw.on('close', () => this.streams.delete(r.raw));
      }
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
    // Where the page was before it became the whole app.
    app.get('/remote', (_q, r) => r.redirect('/'));
    await this.routes(app);
    return app;
  }
}
