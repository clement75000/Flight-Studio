import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { ServerResponse } from 'node:http';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  FORMAT,
  formatSchema,
  newFormatId,
  DIRECTOR_MODES,
  PERIODS,
  SORTS,
  edlSchema,
  frameSchema,
  kitChoicesSchema,
  kitPicturesSchema,
  postedLinkSchema,
  LOOKING,
  PING,
  SETUPS,
  STYLE_TEXT,
  unsafeIn,
  withIds,
  type AppState,
  type ChatEvent,
  type Looking,
} from '@flight-studio/core';
import { chartRoutes } from './chart-routes';
import type { ChartFox } from './chartfox';
import { ADD_WORDS, chatRoutes, FIRST_WORDS, type AskedKind } from './chat-routes';
import { NEXT, type Chats } from './chats';
import type { Config } from './config';
import { cutRoutes } from './cut-routes';
import type { Director } from './director';
import { onNetwork, type Flights } from './flights';
import { HELD, type Jobs } from './jobs';
import type { Landing } from './landing';
import type { Links } from './links';
import type { Recordings } from './recording';
import type { Remote } from './remote';
import { Refused, said } from './refused';
import { checkRoom } from './room';
import { setUp, setUpAsked, type Installer } from './setup';
import type { Storage } from './storage';
import { storageRoutes } from './storage-routes';
import { soundRoutes } from './sound-routes';
import { OWN_FOLDERS } from './sound';
import type { Studio } from './studio';
import type { Usage } from './usage';
import type { Talk } from './claude';

export interface Parts {
  readonly config: Config;
  readonly flights: Flights;
  readonly jobs: Jobs;
  readonly recordings: Recordings;
  readonly studio: Studio;
  readonly chats: Chats;
  readonly landing: Landing;
  readonly usage: Usage;
  readonly director: Director;
  readonly remote: Remote;
  readonly links: Links;
  readonly storage: Storage;
  readonly chartFox: ChartFox;
  readonly install: Installer;
  readonly web: string;
  readonly version: string;
  readonly origins: readonly string[];
}

/** What a flight's folder may show: nothing a browser would run as a page. */
const SHOWN: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
};
/**
 * What a player gets at once when it asks for the rest of a file. A browser opens six connections to a server and
 * keeps one for as long as an answer goes on: a few videos that wait would hold them all, and then no picture loads
 * and no video seeks. The player asks for the next piece when it needs it.
 * A piece has to fit in what the browser takes in for a player that waits: with 1 MB, connections were still held.
 */
const PIECE = 256 * 1024;
/** A range without an end, as a player asks for it, ends after one piece. Any other stays as it is. */
const inPieces = (range: string): string =>
  range.replace(
    /^bytes=(\d{1,15})-$/,
    (_, from: string) => `bytes=${from}-${Number(from) + PIECE - 1}`,
  );
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const COOKIE = 'flight_studio';
/** Changes nothing. A browser sends no origin with these, also when it asks for a file's size before it downloads. */
export const reads = (method: string): boolean => method === 'GET' || method === 'HEAD';
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const parse = <T extends z.ZodType>(schema: T, body: unknown): z.infer<T> => {
  const r = schema.safeParse(body ?? {});
  if (!r.success)
    throw new Refused(
      422,
      `This request can't be read: ${r.error.issues[0]?.path.join('.') ?? ''}`,
    );
  return r.data;
};
const at = z.object({ id: z.string() });
/** Settings a paired device can read and not change. */
const PC_SETTINGS = ['library', 'remoteCockpit', 'remote'] as const;

const PING_MS = 10_000;
export class Events {
  private readonly open = new Set<ServerResponse>();
  private pulse: NodeJS.Timeout | undefined;
  /** How many pages are open. */
  get size(): number {
    return this.open.size;
  }
  add(r: ServerResponse) {
    this.open.add(r);
    this.pulse ??= setInterval(() => {
      this.send(PING);
    }, PING_MS).unref();
    r.on('close', () => {
      this.open.delete(r);
      if (this.open.size) return;
      clearInterval(this.pulse);
      this.pulse = undefined;
    });
  }
  /** Tells every open page what changed: `state`, or a flight's id. */
  send(topic: string) {
    for (const r of this.open) r.write(`data: ${JSON.stringify(topic)}\n\n`);
  }
  /** More of a conversation, under a name of its own: pages that show none never hear it. */
  chat(e: ChatEvent) {
    for (const r of this.open) r.write(`event: chat\ndata: ${JSON.stringify(e)}\n\n`);
  }
  close() {
    for (const r of this.open) r.end();
  }
}

/** What every server of ours has: safe headers, and errors in words. */
export function base(): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 4 << 20, forceCloseConnections: true });
  app.addHook('onRequest', async (_q, r) => {
    r.headers({
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin',
    });
  });
  app.setErrorHandler((e, _q, r) => {
    const status =
      e instanceof Refused
        ? e.status
        : typeof (e as { statusCode?: number }).statusCode === 'number'
          ? (e as { statusCode: number }).statusCode
          : 500;
    void r.code(status).send({ error: said(e) });
  });
  return app;
}

/** The recording while it runs, and its camera. */
function liveRoutes(
  app: FastifyInstance,
  recordings: Recordings,
  director: Director,
  events: Events,
): void {
  app.get('/api/events', (_q, r) => {
    r.hijack();
    r.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    r.raw.write('retry: 1500\n\n');
    events.add(r.raw);
  });
  app.post('/api/record/stop', () => {
    recordings.stop();
    return { ok: true };
  });
  app.post('/api/record/mark', () => {
    recordings.mark();
    return { ok: true };
  });
  app.post('/api/director/mode', (q) => {
    director.setMode(parse(z.object({ mode: z.enum(DIRECTOR_MODES) }), q.body).mode);
    return { ok: true };
  });
  app.post('/api/director/play', (q) => {
    director.play(parse(z.object({ id: z.string() }), q.body).id);
    return { ok: true };
  });
  app.post('/api/director/another', () => {
    director.another();
    return { ok: true };
  });
  app.post('/api/director/give-back', () => {
    director.giveBack();
    return { ok: true };
  });
}

/** The web app's files. `page` says which addresses are its pages. */
export async function webFiles(
  app: FastifyInstance,
  web: string,
  page: (url: string) => boolean,
): Promise<void> {
  await app.register(fastifyStatic, {
    root: web,
    serve: existsSync(web),
    wildcard: false,
    setHeaders: (r, f) => {
      r.header('cache-control', f.includes('assets') ? 'max-age=31536000, immutable' : 'no-cache');
    },
  });
  app.setNotFoundHandler((q, r) =>
    q.method === 'GET' && page(q.url) && existsSync(join(web, 'index.html'))
      ? r.sendFile('index.html')
      : r.code(404).send({ error: 'There is nothing here.' }),
  );
}

export async function makeServer(p: Parts, events: Events): Promise<FastifyInstance> {
  const { config } = p;
  const app = base();
  const signedIn = (cookie: string | undefined) =>
    (cookie ?? '')
      .split(/;\s*/)
      .some((c) => c.startsWith(`${COOKIE}=`) && same(c.slice(COOKIE.length + 1), config.key));

  app.addHook('onRequest', async (q, r) => {
    // Only this computer, asked for by its own name: a web page elsewhere can't reach in, even by DNS tricks.
    if (!p.origins.includes(`http://${q.headers.host ?? ''}`))
      return r.code(403).send({ error: 'Open Flight-Studio by its own address.' });
    if (q.url === '/health') return;
    const key = new URL(q.url, 'http://x').searchParams.get('key');
    if (key && same(key, config.key))
      return r
        .header(
          'set-cookie',
          `${COOKIE}=${config.key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`,
        )
        .redirect('/');
    if (!signedIn(q.headers.cookie))
      return r
        .code(401)
        .type('text/html')
        .send(
          '<!doctype html><meta charset="utf-8"><title>Flight-Studio</title><p>Start Flight-Studio from its shortcut: it opens this page signed in.</p>',
        );
    if (!reads(q.method) && !p.origins.includes(q.headers.origin ?? ''))
      return r.code(403).send({ error: 'This request came from another page.' });
  });

  app.get('/health', () => ({ ok: true, app: 'flight-studio' }));
  await appRoutes(app, p, events, true);
  return app;
}

/**
 * The whole app, the same for this computer's page and for a paired device. The caller has set who may ask.
 * `onPc` false: what only makes sense in front of the PC, or would let a device in, is not there.
 */
export async function appRoutes(
  app: FastifyInstance,
  p: Parts,
  events: Events,
  onPc: boolean,
): Promise<void> {
  const { config, flights, jobs, recordings, studio, chats, director, remote, links, storage } = p;
  const { landing, usage } = p;

  // Nothing is written to a flight whose files are being removed.
  app.addHook('preHandler', (q, _r, done) => {
    const id = (q.params as { id?: string } | null)?.id;
    const writes = q.method !== 'GET' && q.routeOptions.url?.startsWith('/api/flights/');
    done(writes && id && jobs.held(id) ? new Refused(409, HELD) : undefined);
  });

  // Looking at a path on another computer signs this PC in there: only somebody in front of it may ask for that.
  if (!onPc)
    app.addHook('preHandler', (q, _r, done) => {
      const path = (q.body as { path?: unknown } | null | undefined)?.path;
      done(
        typeof path === 'string' && onNetwork(path)
          ? new Refused(403, 'Footage on another computer is opened on the PC itself.')
          : undefined,
      );
    });

  app.get('/api/state', (): AppState => ({
    now: Date.now(),
    onPc,
    version: p.version,
    settings: config.settings,
    tools: config.checks(),
    recording: recordings.now,
    marks: recordings.marks,
    jobs: jobs.list,
    asks: chats.asks,
    mock: config.mock,
    director: director.view,
    plan: studio.nextPlan(),
    connections: links.view,
  }));
  app.post('/api/connections/check', () => {
    links.again();
    return { ok: true };
  });
  // Always the same programs and packages, whoever asks: a paired device may ask for them too.
  app.post('/api/setup/:part', (q) =>
    setUp(p, parse(z.object({ part: z.enum(SETUPS) }), q.params).part),
  );
  liveRoutes(app, recordings, director, events);
  app.put('/api/settings', async (q) => {
    const asked = q.body as Record<string, unknown> | null;
    if (!onPc)
      for (const k of PC_SETTINGS)
        if (asked?.[k] !== undefined && asked[k] !== config.settings[k])
          throw new Refused(403, 'Folders and remote access are changed on the PC itself.');
    const next = asked?.['library'];
    if (recordings.on && next !== undefined && next !== config.settings.library)
      throw new Refused(
        409,
        'A recording is running in this flights folder. Stop it before you choose another.',
      );
    const s = config.save(q.body);
    config.refresh();
    await remote.apply();
    events.send('state');
    return s;
  });

  /** One more, whatever else is being changed under Settings. */
  app.post('/api/formats', (q) => {
    const f = parse(formatSchema.omit({ id: true }), q.body);
    const { formats } = config.settings;
    if (formats.length >= FORMAT.most)
      throw new Refused(
        409,
        `There are ${FORMAT.most} formats already. Remove one under Settings.`,
      );
    if (formats.some((x) => x.name.toLowerCase() === f.name.toLowerCase()))
      throw new Refused(409, `There is a format called ${f.name} already. Choose another name.`);
    const id = newFormatId();
    config.save({ formats: [...formats, { id, ...f }] });
    events.send('state');
    return { id };
  });

  app.get('/api/flights', () => flights.list());
  app.get('/api/flights/:id', (q) => {
    const { id } = parse(at, q.params);
    if (!recordings.on) landing.takeCharts(id).catch(() => {});
    return flights.view(id);
  });
  /** Nothing may run for this flight now. */
  const still = (id: string) => recordings.on || jobs.held(id);
  app.patch('/api/flights/:id', async (q) => {
    const { id } = parse(at, q.params);
    const { title, cover } = parse(
      z.object({
        title: z.string().trim().min(1).max(80).optional(),
        cover: frameSchema.optional(),
      }),
      q.body,
    );
    if (title) flights.setMeta(id, { title });
    if (cover) {
      const take = flights.takes(id).find((t) => t.seg === cover.seg);
      if (!take || cover.at > take.seconds)
        throw new Refused(400, 'That picture is not in the footage of this flight.');
      flights.setCover(id, cover);
      await studio.covers.file(id, () => still(id));
    }
    events.send(id);
    return { ok: true };
  });
  app.get('/api/flights/:id/cover', async (q, r) => {
    const { id } = parse(at, q.params);
    const file = await studio.covers.file(id, () => still(id));
    if (!file) throw new Refused(404, 'This flight has no picture yet.');
    return r
      .type('image/jpeg')
      .sendFile(file, flights.folder(id), { cacheControl: true, maxAge: 0 });
  });
  // The page asks when the words of the opening or the end screen have changed. It waits for its turn like all work.
  app.post('/api/flights/:id/pages', (q) => {
    const { id } = parse(at, q.params);
    flights.folder(id);
    const on = jobs.list.some(
      (j) => j.flight === id && j.kind === 'pages' && ['waiting', 'running'].includes(j.state),
    );
    // One that is on looks at the cut again before it ends.
    if (!on) jobs.add(id, 'pages', (s) => studio.pages(id, s));
    return { ok: true };
  });
  // The mark the edit engine puts in a corner of the film, for the preview.
  app.get('/api/flights/:id/logo', (q, r) => {
    const { skills } = config.have;
    const app = flights.takes(parse(at, q.params).id).some((t) => t.hasApp);
    if (!skills) throw new Refused(404, 'There is no logo.');
    const dir = join(skills, 'studio', 'products', app ? 'remote-cockpit' : 'shot-director');
    return r.sendFile('logo-1024.png', dir, { cacheControl: true, maxAge: 0 });
  });
  app.post('/api/inspect', (q) =>
    flights.inspect(parse(z.object({ path: z.string().min(1) }), q.body).path),
  );
  storageRoutes(app, storage, events);
  app.post('/api/open', async (q) => {
    const b = parse(
      z.object({
        path: z.string().min(1),
        takes: z.array(z.string()).min(1),
        title: z.string().default(''),
        cut: z.boolean().default(true),
      }),
      q.body,
    );
    await storage.mayOpen(b.path, b.takes, b.cut);
    const id = flights.open(flights.inspect(b.path), b.takes, b.title, b.cut);
    jobs.add(id, 'prepare', (s) => landing.prepare(id, s));
    return { id };
  });

  cutRoutes(app, p, events);
  soundRoutes(app, p, events);
  chartRoutes(app, p, events, onPc);
  app.put('/api/flights/:id/cut', (q) => {
    const { id } = parse(at, q.params);
    const b = parse(z.object({ cut: edlSchema, revision: z.string() }), q.body);
    const cut = withIds(b.cut);
    // A cut made by hand in the folder may hold what a page may not add: that stays as it is.
    const now = flights.cut(id);
    const had = new Set(now ? unsafeIn(now, flights.folder(id)) : []);
    if (unsafeIn(cut, flights.folder(id)).some((x) => !had.has(x)))
      throw new Refused(422, 'This cut uses a file from outside its flight, so it was not saved.');
    return { revision: flights.saveCut(id, cut, b.revision) };
  });
  app.post('/api/flights/:id/proposal/decide', (q) => {
    const { id } = parse(at, q.params);
    const some = z.array(z.number()).max(60);
    const none = some.default([]);
    const taken = z.object({ accepted: some, sounds: none, highlight: none, shorts: none });
    studio.decide(id, parse(taken, q.body));
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/proposal/back', (q) => {
    const { id } = parse(at, q.params);
    studio.bringBack(id);
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/seen', (q) => {
    const { id } = parse(at, q.params);
    if (flights.meta(id).fresh) flights.setMeta(id, { fresh: false });
    events.send(id);
    return { ok: true };
  });
  /** Takes the new wording of the house style, as the user left it, or drops it. */
  app.post('/api/flights/:id/style', (q) => {
    const { id } = parse(at, q.params);
    const { style } = parse(z.object({ style: z.string().max(STYLE_TEXT).nullable() }), q.body);
    if (style !== null) config.save({ style });
    rmSync(join(flights.folder(id), 'studio', 'style.json'), { force: true });
    events.send('state');
    events.send(id);
    return { ok: true };
  });
  app.get('/api/flights/:id/kit', (q) => studio.kit.view(parse(at, q.params).id));
  app.put('/api/flights/:id/kit', async (q) => {
    const { id } = parse(at, q.params);
    await studio.kit.settle(id, parse(kitChoicesSchema, q.body));
    return { ok: true };
  });
  app.get('/api/flights/:id/progress', (q) => studio.kit.progress(parse(at, q.params).id));
  app.put('/api/flights/:id/posted/:of', (q) => {
    const { id, of } = parse(at.extend({ of: z.string().max(200) }), q.params);
    const { link } = parse(z.object({ link: z.string().max(500).default('') }), q.body);
    const whole = postedLinkSchema.safeParse(link);
    if (!whole.success)
      throw new Refused(
        422,
        'This is not an address on the web. Copy it from the site, or leave it empty.',
      );
    studio.kit.setPosted(id, of, whole.data);
    events.send(id);
    return { ok: true };
  });
  app.delete('/api/flights/:id/posted/:of', (q) => {
    const { id, of } = parse(at.extend({ of: z.string().max(200) }), q.params);
    studio.kit.setPosted(id, of, null);
    events.send(id);
    return { ok: true };
  });
  app.delete('/api/flights/:id/kit/pictures', async (q) => {
    const { id } = parse(at, q.params);
    const { picture } = parse(z.object({ picture: z.string().min(1).max(500) }), q.body);
    // Both write there, or read the picture that would go.
    for (const kind of ['publish', 'pictures'] as const)
      if (jobs.list.some((j) => j.flight === id && j.kind === kind && j.state === 'running'))
        throw new Refused(409, 'Pictures are being made. Let that finish, or stop it.');
    await studio.kit.removePicture(id, picture);
    events.send(id);
    return { ok: true };
  });
  app.post('/api/flights/:id/kit/pictures', (q) => {
    const { id } = parse(at, q.params);
    const wanted = parse(kitPicturesSchema, q.body);
    jobs.check(id, 'pictures');
    studio.kit.checkPictures(id, wanted);
    return jobs.add(id, 'pictures', (s) => studio.kit.makePictures(id, wanted, s));
  });

  const text = z.object({
    text: z.string().max(4000).default(''),
    /** Only for a first cut. Not given: the one the flight has. */
    format: z.string().nullable().optional(),
    /** Only for a first cut: render the film when it is made. */
    film: z.boolean().default(false),
    /** Only for a kit: just the videos that it doesn't have yet. */
    add: z.boolean().default(false),
    /** Only for a note: the page it is written on. */
    looking: z.enum(LOOKING).nullable().default(null),
  });
  type S = Parameters<Studio['prepare']>[1];
  const work = {
    prepare: (id: string, s: S) => landing.prepare(id, s, true),
    render: (id: string, s: S) => studio.render(id, s),
  };
  const asked: Record<
    AskedKind,
    (id: string, w: string, s: S, t: Talk, looking: Looking | null) => Promise<void>
  > = {
    cut: (id, w, s, t) => studio.firstCut(id, w, s, t),
    note: async (id, w, s, t, looking) => {
      setUpAsked(p, await studio.note(id, w, looking, s, t), t);
    },
    critic: (id, _w, s, t) => studio.critic(id, s, t),
    style: (id, _w, s, t) => studio.learnStyle(id, s, t),
    music: (id, w, s, t) => studio.music(id, w, s, t),
    opener: (id, w, s, t) => studio.opener(id, w, s, t),
    highlight: (id, w, s, t) => studio.highlight(id, w, s, t),
    shorts: (id, w, s, t) => studio.shorts(id, w, s, t),
    effects: (id, w, s, t) => studio.ideas(id, w, s, t),
    narrate: (id, w, s, t) => studio.narrate(id, w, s, t),
    charts: (id, _w, s, t) => studio.findCharts(id, s, t),
    publish: (id, _w, s, t) => studio.publish(id, false, s, t),
  };
  app.post('/api/flights/:id/do/:kind', async (q) => {
    const { id, kind } = parse(
      at.extend({
        kind: z.enum([
          'prepare',
          'cut',
          'note',
          'critic',
          'render',
          'publish',
          'style',
          'music',
          'effects',
          'shorts',
          'highlight',
          'opener',
          'narrate',
          'charts',
        ]),
      }),
      q.params,
    );
    const { text: said, format, film, looking, add } = parse(text, q.body);
    const words = said.trim();
    flights.folder(id);
    if (kind === 'note' && !words) throw new Refused(422, 'Write what to change.');
    if (kind === 'prepare' || kind === 'render') {
      jobs.check(id, kind);
      await checkRoom(config, flights, id, kind, true);
      return jobs.add(id, kind, (s) => work[kind](id, s));
    }
    // Found by comparing: what the address says is never used as a name itself.
    const answer = Object.entries(asked).find(([name]) => name === kind)?.[1];
    const opening = Object.entries(FIRST_WORDS).find(([name]) => name === kind)?.[1];
    if (!answer || !opening) throw new Refused(404, 'The studio can’t do that.');
    // Each request to Claude is a conversation, kept from the moment it is asked for.
    jobs.check(id, kind);
    if (kind === 'cut') {
      // The user starts it: nothing more happens by itself, and what they wrote is what the film is about.
      const chosen = format === undefined ? null : { format: flights.format(format, id) };
      landing.forget(id);
      if (chosen) flights.setMeta(id, chosen);
      if (words) flights.setMeta(id, { brief: words.slice(0, 2000) });
    }
    const adds = kind === 'publish' && add;
    const first = adds ? ADD_WORDS : opening(words);
    const chat = chats.open(id, kind, first.title, first.text);
    const turn = (s: S) =>
      chats.turn(id, chat, s, (t) =>
        adds ? studio.publish(id, true, s, t) : answer(id, words, s, t, looking),
      );
    const begin = kind === 'cut' && film ? landing.film(id, chat, words) : turn;
    return jobs.add(id, kind, begin, chat);
  });
  chatRoutes(app, p);
  app.post('/api/jobs/:id/stop', (q) => {
    const { id } = parse(at, q.params);
    const flight = jobs.list.find((j) => j.id === id)?.flight;
    jobs.stop(id);
    if (flight && flights.ids().includes(flight)) landing.forget(flight);
    return { ok: true };
  });

  // Before the flight ---------------------------------------------------------------------------
  app.post('/api/plan', (q) => {
    const said = parse(
      z.object({
        text: z.string().max(2000).default(''),
        format: z.string().nullable().default(null),
      }),
      q.body,
    );
    const words = said.text.trim();
    const format = config.settings.formats.find((f) => f.id === said.format) ?? null;
    const moves = [...config.moves.values()].map((x) => x.move);
    jobs.check(NEXT, 'plan');
    const chat = chats.open(
      NEXT,
      'plan',
      'Shot plan',
      `Plan the shots of my next flight.${words ? `\n\n${words}` : ''}`,
    );
    return jobs.add(
      NEXT,
      'plan',
      (s) => chats.turn(NEXT, chat, s, (t) => studio.planShots(words, format, moves, s, t)),
      chat,
    );
  });
  app.delete('/api/plan', () => {
    rmSync(join(config.data, 'next', 'studio', 'shotplan.json'), { force: true });
    events.send('state');
    return { ok: true };
  });
  if (onPc) {
    app.get('/api/remote', () => remote.view());
    app.post('/api/remote/code', () => {
      remote.newCode();
      return remote.view();
    });
    app.delete('/api/remote/:id', (q) => {
      remote.forget(parse(at, q.params).id);
      return remote.view();
    });
    // What Hangar, which installs and starts the app, reads and asks: `docs/hangar-json.md` there. Times in seconds.
    const forHangar = () => {
      const { on, addresses, code, devices, problem } = remote.view();
      return {
        on,
        port: remote.port,
        error: problem || null,
        addresses,
        code: code && { digits: code.text, until: Math.floor(code.until / 1000) },
        devices: devices.map((d) => ({ ...d, at: Math.floor(d.at / 1000) })),
      };
    };
    app.get('/api/hangar', forHangar);
    app.put('/api/hangar', async (q) => {
      config.save({ remote: parse(z.object({ on: z.boolean() }), q.body).on });
      await remote.apply();
      events.send('state');
      return forHangar();
    });
    app.post('/api/hangar', (q) => {
      const asked = parse(
        z.union([
          z.strictObject({ code: z.literal(true) }),
          z.strictObject({ remove: z.string().min(1) }),
        ]),
        q.body,
      );
      if ('code' in asked) remote.newCode();
      else if (asked.remove === 'all') for (const d of remote.view().devices) remote.forget(d.id);
      else remote.forget(asked.remove);
      return forHangar();
    });
    const explorer = (what: string) => {
      if (process.platform === 'win32' && !config.mock)
        spawn('explorer.exe', [what], { stdio: 'ignore', detached: true })
          .on('error', () => {})
          .unref();
    };
    app.post('/api/flights/:id/reveal', (q) => {
      const { id } = parse(at, q.params);
      explorer(
        `/select,${flights.file(id, parse(z.object({ path: z.string().min(1) }), q.body).path)}`,
      );
      return { ok: true };
    });
    app.post('/api/flights/:id/music-folder', (q) => {
      const { kind } = parse(z.object({ kind: z.enum(OWN_FOLDERS) }), q.body);
      explorer(studio.sound.ownFolder(parse(at, q.params).id, kind));
      return { ok: true };
    });
  }

  const usageAsked = z.object({
    period: z.enum(PERIODS).default('month'),
    flight: z.string().optional(),
    kind: z.string().optional(),
    model: z.string().optional(),
    sort: z.enum(SORTS).default('newest'),
  });
  app.get('/api/usage', (q) => {
    const { period, sort, ...only } = parse(usageAsked, q.query);
    return usage.report(period, only, sort);
  });
  app.get('/api/usage/usual', () => usage.usual());

  const mode = z.enum(['game', 'app']);
  app.post('/api/record/check', (q) =>
    recordings.preflight(
      parse(z.object({ mode }), q.body).mode,
      jobs,
      links.view.simulator === 'up',
    ),
  );
  app.post('/api/record/start', (q) =>
    recordings.start(
      parse(
        z.object({
          mode,
          test: z.boolean().default(false),
          flight: z.string().nullable().default(null),
          title: z.string().max(80).default(''),
          brief: z.string().trim().max(2000).default(''),
          format: z.string().nullable().default(null),
        }),
        q.body,
      ),
      jobs,
    ),
  );
  app.get('/api/record/test', () => ({ health: recordings.testHealth() }));
  app.post('/api/record/pair', async (q) => {
    await recordings.pair(parse(z.object({ code: z.string() }), q.body).code);
    return { ok: true };
  });

  // A page's address has no ending: a file that is not there is told so. What follows the ? may name one, as
  // the open post of a kit does.
  await webFiles(app, p.web, (url) => !/^\/(api|media)|^[^?]*\.\w+(\?|$)/.test(url));
  app.get('/media/:id/*', (q, r) => {
    const { id, '*': path } = parse(at.extend({ '*': z.string() }), q.params);
    const type = SHOWN[extname(path).toLowerCase()];
    if (!type) throw new Refused(404, 'That file is not shown here.');
    flights.file(id, path);
    const how = { root: flights.folder(id), cacheControl: true, maxAge: 0 };
    r.type(type);
    // Range requests, so a two-hour video seeks at once, and a download that was cut off goes on. The version in
    // the address changes with the file. Told to download, a phone saves a video that it would play.
    if ((q.query as { download?: string }).download !== undefined)
      return r.download(path, basename(path), how);
    if (q.raw.headers.range) q.raw.headers.range = inPieces(q.raw.headers.range);
    return r.sendFile(path, how);
  });
}
