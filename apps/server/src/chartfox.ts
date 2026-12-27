import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { z } from 'zod';
import {
  CHART_KINDS,
  CHART_NAMES,
  matchCharts,
  type ChartFoxView,
  type ChartKind,
  type Flown,
  type ListedChart,
  type Viewing,
} from '@flight-studio/core';
import { fetchCharts, hasChartSkill } from '@flight-studio/media';
import type { OfficialLink } from './charts';
import { readJson, writeWhole, type Config } from './config';
import { Refused, said } from './refused';
import { noVault, pretendVault, VaultFailed, windowsVault, type Vault } from './vault';

/** May be put in when the app is built. The user's own goes before it. */
declare const BUILT_CHARTFOX_ID: string | undefined;
const builtIn = (): string =>
  process.env['CHARTFOX_CLIENT_ID'] ??
  (typeof BUILT_CHARTFOX_ID === 'string' ? BUILT_CHARTFOX_ID : '');
/** ChartFox sends the user back here: the address the app is registered with. */
const PORT = 4485;
const SCOPES =
  'oauth:user:name airports:view charts:index charts:view charts:files charts:view_source_url';
const WAIT_MS = 5 * 60_000;
const DAY_MS = 24 * 3600_000;
const PAGES = 15;

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().optional(),
  expires_in: z.number().default(900),
});
/** The sign-in as it is on disk. Only what is sealed lets anybody in. */
const keptSchema = z.object({ name: z.string(), until: z.number(), sealed: z.string().min(1) });
/** The application at ChartFox that signs in. Not every one has a secret: it is then empty, and never sent. */
const appSchema = z.object({ client: z.string(), secret: z.string().default('') });
type App = z.infer<typeof appSchema>;
/** What is sealed: the keys, and the application they belong to. */
const keysSchema = appSchema.extend({ access: z.string(), refresh: z.string() });
type Keys = z.infer<typeof keysSchema>;
/** The user's own application as it is on disk. `secret` only says that there is one. */
const ownSchema = z.object({ sealed: z.string().min(1), secret: z.boolean().default(false) });
/** What was sealed for it. Version 0.1.6 sealed the client ID alone, as it is. */
const unsealed = (text: string): App => {
  try {
    return appSchema.parse(JSON.parse(text));
  } catch {
    return { client: text, secret: '' };
  }
};
const asked = ({ client, secret }: App): Record<string, string> => ({
  client_id: client,
  ...(secret && { client_secret: secret }),
});
/** As ChartFox may write an ID or a secret: no spaces, nothing that can't be seen. */
const WRITTEN = /^[\x21-\x7e]{1,200}$/;
const id = z.union([z.string(), z.number()]).transform(String);
const listSchema = z.object({
  data: z.array(
    z.object({
      id,
      name: z.string().nullish(),
      code: z.string().nullish(),
      type: z.coerce.number().catch(99),
    }),
  ),
  // Without it nobody would notice that the rest of the list is missing.
  last_page: z.number(),
});
const chartSchema = z.object({
  source_url: z.string().nullish().catch(null),
  files: z
    .array(z.object({ url: z.string() }))
    .nullish()
    .catch(null),
});
const cachedSchema = z.array(
  z.object({ id: z.string(), name: z.string(), code: z.string(), type: z.number() }),
);

interface Waiting {
  readonly turn: number;
  readonly app: App;
  readonly state: string;
  readonly verifier: string;
  readonly address: string;
  readonly server: Server;
  readonly timer: NodeJS.Timeout;
}
const NOT_ALLOWED = 'You did not allow it on ChartFox, so nothing is connected.';
const notConnected = () => new Refused(409, 'ChartFox is not connected.');
/** Why a sign-in failed, and what to do. */
const why = (e: unknown, { secret }: App): string =>
  e instanceof VaultFailed
    ? e.message
    : `ChartFox did not let Flight-Studio in: ${said(e)}.${
        e instanceof Refused && [400, 401, 403].includes(e.status)
          ? secret
            ? ' Check the client ID, the client secret and the return address of your application at ChartFox.'
            : ' Check the client ID and the return address of your application at ChartFox. If it has a client secret, enter that too.'
          : ''
      }`;
const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><p>${text}</p>`;

/**
 * The user's own ChartFox account (ADR 0018). It signs in as desktop apps do: in the browser, with an answer that
 * is taken once. It comes to this PC by itself, or is pasted on a paired device. The user's client ID, its
 * secret and the sign-in are sealed by Windows. What ChartFox shows is for looking at in the app: it is kept outside the flights, never goes
 * into a film or to Claude, and is deleted with the account.
 */
export class ChartFox {
  private waiting: Waiting | null = null;
  private problem = '';
  private refreshing: Promise<string> | null = null;
  /** Raised when a sign-in begins or is dropped: work of an earlier one then stores nothing. */
  private turn = 0;
  /** The turn whose answer has come and is being taken in. */
  private entering: number | null = null;
  /** The keys as last opened or sealed, so that Windows isn't asked every time. */
  private opened: { sealed: string; keys: Keys } | null = null;
  constructor(
    private readonly config: Config,
    private readonly changed: () => void,
    private readonly browser: (url: string) => void = () => {},
    private readonly vault: Vault = config.mock
      ? pretendVault
      : process.platform === 'win32'
        ? windowsVault
        : noVault,
  ) {}
  private get sites(): { api: string; port: number } {
    const test = this.config.mock ? process.env['FS_CHARTFOX'] : undefined;
    return {
      api: test ?? 'https://api.chartfox.org',
      port: test ? Number(process.env['FS_CHARTFOX_PORT'] ?? PORT) : PORT,
    };
  }
  private readonly file = () => join(this.config.data, 'chartfox.json');
  private readonly ownFile = () => join(this.config.data, 'chartfox-app.json');
  private readonly home = () => join(this.config.data, 'chartfox');
  /** Where ChartFox sends the user back to. The user's application there must name the same address. */
  private get back(): string {
    return `http://127.0.0.1:${this.sites.port}/chartfox`;
  }
  /** The user's own client ID and secret, sealed. */
  private get own(): z.infer<typeof ownSchema> | null {
    const r = ownSchema.safeParse(readJson(this.ownFile()));
    return r.success ? r.data : null;
  }
  private get account(): z.infer<typeof keptSchema> | null {
    const r = keptSchema.safeParse(readJson(this.file()));
    return r.success ? r.data : null;
  }
  view(): ChartFoxView {
    const { account, waiting, problem, own } = this;
    const ownClient = own !== null;
    const busy = waiting !== null || this.entering !== null;
    return {
      state: account ? 'on' : busy ? 'waiting' : ownClient || builtIn() ? 'off' : 'no-client',
      name: account?.name ?? '',
      ownClient,
      ownSecret: own?.secret ?? false,
      returnsTo: this.back,
      address: waiting?.address ?? '',
      problem,
    };
  }

  // The client ID --------------------------------------------------------------------------------
  /** Stores the user's own client ID, with its secret if it has one, in place of both. An earlier sign-in ends. */
  async useClient(givenClient: string, givenSecret = ''): Promise<ChartFoxView> {
    const [client, secret] = [givenClient.trim(), givenSecret.trim()];
    if (!WRITTEN.test(client))
      throw new Refused(
        422,
        'This is not a client ID. Copy it from ChartFox again, without spaces.',
      );
    if (secret && !WRITTEN.test(secret))
      throw new Refused(
        422,
        'This is not a client secret. Copy it from ChartFox again, without spaces.',
      );
    const { turn } = this;
    const sealed = await this.vault.seal(JSON.stringify({ client, secret } satisfies App));
    if (turn !== this.turn)
      throw new Refused(409, 'The ChartFox connection changed meanwhile. Try again.');
    this.disconnect();
    writeWhole(this.ownFile(), JSON.stringify({ sealed, secret: secret !== '' }));
    return this.view();
  }
  /** Forgets the user's client ID and secret, and with them the sign-in. */
  forgetClient(): void {
    this.disconnect();
    rmSync(this.ownFile(), { force: true });
  }
  private async app(): Promise<App> {
    const sealed = this.own?.sealed;
    // One that everybody gets with the app could not keep a secret.
    if (!sealed) return { client: builtIn(), secret: '' };
    const text = await this.vault.open(sealed);
    if (text !== null) return unsealed(text);
    if (this.own?.sealed === sealed) rmSync(this.ownFile(), { force: true });
    this.changed();
    throw new Refused(
      409,
      'The client ID was stored on another PC or for another Windows account, and can’t be read here. Enter it again.',
    );
  }

  // Signing in -----------------------------------------------------------------------------------
  /** `here`: asked for on this PC, where its browser can show ChartFox's page. */
  async connect(here = true): Promise<ChartFoxView> {
    this.end();
    this.problem = '';
    const turn = ++this.turn;
    const app = await this.app();
    if (!app.client) throw new Refused(409, 'Enter your ChartFox client ID first.');
    const { api, port } = this.sites;
    const { back } = this;
    const [state, verifier] = [randomBytes(32), randomBytes(48)].map((b) =>
      b.toString('base64url'),
    );
    if (!state || !verifier) throw new Error('No random numbers');
    const address = `${api}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: app.client,
      redirect_uri: back,
      scope: SCOPES,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString()}`;
    const server = createServer((q, r) => {
      const url = new URL(q.url ?? '/', back);
      const say = (status: number, title: string, text: string) => {
        r.writeHead(status, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'",
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
          connection: 'close',
        }).end(page(title, text));
      };
      const w = this.waitingFor(url);
      if (q.method !== 'GET' || q.headers.host !== `127.0.0.1:${port}` || w?.state !== state) {
        say(400, 'Flight-Studio', 'This is not the answer Flight-Studio waits for.');
        return;
      }
      void this.take(w, url).then((ok) => {
        if (ok)
          say(200, 'Connected', 'Flight-Studio is connected to ChartFox. You can close this page.');
        else
          say(
            200,
            'Not connected',
            'Flight-Studio is not connected to ChartFox. Go back to it to try again.',
          );
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    }).catch(() => {
      throw new Refused(
        409,
        `Another program uses the address ChartFox answers to (port ${port}). Close it and try again.`,
      );
    });
    if (turn !== this.turn) {
      server.close();
      throw new Refused(409, 'The ChartFox connection changed meanwhile. Try again.');
    }
    const timer = setTimeout(() => {
      this.end();
      this.problem = 'Nobody signed in within five minutes. Try again.';
      this.changed();
    }, WAIT_MS);
    timer.unref();
    this.waiting = { turn, app, state, verifier, address, server, timer };
    if (here) this.browser(address);
    return this.view();
  }
  /**
   * The answer from another device: ChartFox sent its browser to 127.0.0.1, where nobody is, and the user pastes the
   * address of that page. It is of no use to anybody else: the proof that goes with it never left this PC.
   */
  async answer(given: string): Promise<ChartFoxView> {
    if (!this.waiting)
      throw new Refused(409, 'No sign-in waits for this any more. Connect ChartFox again.');
    const text = given.trim();
    // Some browsers leave the beginning out.
    const whole = /^https?:/i.test(text) ? text : `http://${text}`;
    const url = URL.canParse(whole) ? new URL(whole) : null;
    const w = url && this.waitingFor(url);
    if (!w || !(url.searchParams.has('code') || url.searchParams.has('error')))
      throw new Refused(
        422,
        `This is not the address of the last page. After you sign in, copy the whole address. It begins with ${this.back}.`,
      );
    await this.take(w, url);
    return this.view();
  }
  /** The sign-in that an address answers, if one waits for it. */
  private waitingFor(url: URL): Waiting | null {
    const w = this.waiting;
    if (!w || url.pathname !== '/chartfox') return null;
    const given = Buffer.from(url.searchParams.get('state') ?? '');
    const ours = Buffer.from(w.state);
    return given.length === ours.length && timingSafeEqual(given, ours) ? w : null;
  }
  /** Takes an answer, once, whatever comes of it. Says whether it let the user in. */
  private async take({ turn, app, verifier }: Waiting, url: URL): Promise<boolean> {
    this.end();
    this.entering = turn;
    const code = url.searchParams.get('code');
    try {
      if (code) await this.enter(turn, app, verifier, code);
      else if (turn === this.turn) this.problem = NOT_ALLOWED;
      return Boolean(code);
    } catch (e) {
      if (turn === this.turn) this.problem = why(e, app);
      return false;
    } finally {
      if (this.entering === turn) this.entering = null;
      this.changed();
    }
  }
  /** Stops waiting for an answer. */
  end(): void {
    const w = this.waiting;
    this.waiting = null;
    if (!w) return;
    clearTimeout(w.timer);
    w.server.close();
  }
  private async enter(turn: number, app: App, verifier: string, code: string) {
    const t = await this.ask({
      grant_type: 'authorization_code',
      ...asked(app),
      ...{ redirect_uri: this.back, code_verifier: verifier, code },
    });
    if (!t.refresh_token) throw new Error('it gave no lasting access');
    const user = await this.read(
      '/v2/user',
      t.access_token,
      z.object({ full_name: z.string() }),
    ).catch(() => null);
    const keys = { access: t.access_token, refresh: t.refresh_token, ...app };
    await this.keep(turn, keys, t.expires_in, (user?.full_name ?? '').slice(0, 100));
  }
  private async keep(turn: number, keys: Keys, seconds: number, name: string): Promise<void> {
    const until = Date.now() + seconds * 1000;
    const sealed = await this.vault.seal(JSON.stringify(keys));
    // Disconnected meanwhile: it must not come back.
    if (turn !== this.turn) throw notConnected();
    writeWhole(this.file(), JSON.stringify({ name, until, sealed }));
    this.opened = { sealed, keys };
  }
  private async ask(body: Record<string, string>): Promise<z.infer<typeof tokenSchema>> {
    const r = await fetch(`${this.sites.api}/oauth/token`, {
      method: 'POST',
      headers: { accept: 'application/json' },
      body: new URLSearchParams(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Refused(r.status, `it answered ${r.status}`);
    return tokenSchema.parse(await r.json());
  }
  /** Forgets the account, and everything that came from it. The client ID stays: it is entered once. */
  disconnect(): void {
    this.end();
    this.turn++;
    this.entering = null;
    this.opened = null;
    this.refreshing = null;
    this.problem = '';
    rmSync(this.file(), { force: true });
    rmSync(this.home(), { recursive: true, force: true });
  }

  // Asking ---------------------------------------------------------------------------------------
  private token(): Promise<string> {
    // Several may ask at once, and a renewal may only work the first time.
    if (this.refreshing) return this.refreshing;
    const asked = this.fresh().finally(() => {
      if (this.refreshing === asked) this.refreshing = null;
    });
    return (this.refreshing = asked);
  }
  private async fresh(): Promise<string> {
    const { turn, account: now } = this;
    if (!now) throw notConnected();
    const keys = await this.keys(now.sealed);
    if (turn !== this.turn) throw notConnected();
    if (!keys)
      return this.signedOut(
        turn,
        'The ChartFox sign-in was stored on another PC or for another Windows account. Connect it again.',
      );
    if (now.until > Date.now() + 30_000) return keys.access;
    try {
      const t = await this.ask({
        grant_type: 'refresh_token',
        ...asked(keys),
        refresh_token: keys.refresh,
      });
      const next = { ...keys, access: t.access_token, refresh: t.refresh_token ?? keys.refresh };
      await this.keep(turn, next, t.expires_in, now.name);
      return t.access_token;
    } catch (e) {
      if (e instanceof Refused && [400, 401, 403].includes(e.status)) this.signedOut(turn);
      throw e;
    }
  }
  /** Null when this Windows account can't read them. */
  private async keys(sealed: string): Promise<Keys | null> {
    if (this.opened?.sealed === sealed) return this.opened.keys;
    const text = await this.vault.open(sealed);
    if (text === null) return null;
    const keys = keysSchema.parse(JSON.parse(text));
    // Disconnected meanwhile: they are not held on to.
    if (this.account?.sealed === sealed) this.opened = { sealed, keys };
    return keys;
  }
  private signedOut(turn: number, text = 'ChartFox signed this PC out. Connect it again.'): never {
    // An answer to an earlier sign-in says nothing about this one.
    if (turn !== this.turn) throw notConnected();
    this.disconnect();
    this.problem = text;
    this.changed();
    throw new Refused(409, text);
  }
  private async read<T extends z.ZodType>(
    path: string,
    token: string,
    schema: T,
  ): Promise<z.infer<T>> {
    const r = await fetch(`${this.sites.api}${path}`, {
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Refused(r.status, `ChartFox answered ${r.status}.`);
    return schema.parse(await r.json());
  }
  private async get<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
    const { turn } = this;
    const token = await this.token();
    try {
      return await this.read(path, token, schema);
    } catch (e) {
      if (e instanceof Refused && e.status === 401) this.signedOut(turn);
      if (e instanceof Refused) throw new Refused(502, e.message);
      throw new Refused(502, `ChartFox can’t be read now: ${said(e)}`);
    }
  }
  /** An airport's charts. Asked for once a day at most. */
  private async list(icao: string): Promise<ListedChart[]> {
    const file = join(this.home(), `${icao}.json`);
    const kept = cachedSchema.safeParse(readJson(file));
    if (kept.success && Date.now() - statSync(file).mtimeMs < DAY_MS) return kept.data;
    const all: ListedChart[] = [];
    for (let n = 1, last = 1; n <= Math.min(last, PAGES); n++) {
      const r = await this.get(`/v2/airports/${icao}/charts?page=${n}`, listSchema);
      last = r.last_page;
      all.push(...r.data.map((c) => ({ ...c, name: c.name ?? '', code: c.code ?? '' })));
    }
    mkdirSync(this.home(), { recursive: true });
    writeWhole(file, JSON.stringify(all));
    return all;
  }
  private async matching(f: Flown, kinds: readonly ChartKind[]) {
    const out: { kind: ChartKind; icao: string; chart: ListedChart }[] = [];
    for (const kind of kinds) {
      const { icao } = kind.startsWith('departure') ? f.from : f.to;
      if (!icao) continue;
      const list = await this.list(icao);
      out.push(...matchCharts(kind, f, list).map((chart) => ({ kind, icao, chart })));
    }
    return out;
  }
  /**
   * The publishers' own links to the charts a flight used, where the account may see them. One may hold a key of
   * the publisher's, so it is only handed on, and never written down.
   */
  async official(
    f: Flown,
    kinds: readonly ChartKind[],
    signal: AbortSignal,
  ): Promise<OfficialLink[]> {
    if (!this.account) return [];
    const out: OfficialLink[] = [];
    for (const { kind, icao, chart } of await this.matching(f, kinds)) {
      signal.throwIfAborted();
      const { source_url: url } = await this.get(
        `/v2/charts/${encodeURIComponent(chart.id)}`,
        chartSchema,
      );
      // Its title is ours: ChartFox's own words go no further than the page.
      if (url?.startsWith('https://') && URL.canParse(url))
        out.push({ kind, title: `${icao}: ${CHART_NAMES[kind]}`, url });
    }
    return out;
  }
  async viewing(f: Flown): Promise<Viewing> {
    if (!this.account) return { connected: false, charts: [] };
    const found = await this.matching(f, CHART_KINDS);
    return {
      connected: true,
      charts: found.map(({ kind, icao, chart }) => ({
        ...{ id: chart.id, kind, icao },
        name: chart.name || chart.code || CHART_NAMES[kind],
      })),
    };
  }
  /** A chart as a picture to look at. Kept with the account, outside every flight. */
  async picture(chart: string): Promise<{ root: string; file: string }> {
    if (!/^[A-Za-z0-9-]{1,50}$/.test(chart)) throw new Refused(404, 'There is no such chart.');
    if (!this.account) throw notConnected();
    const root = this.home();
    const name = `c-${chart.toLowerCase()}`;
    // Looked up among the copies that are there: no path is made of what a page asked for.
    const plain = join(root, 'assets', 'plain');
    const kept = existsSync(plain) && readdirSync(plain).find((n) => n === `${name}.png`);
    if (kept) return { root, file: `assets/plain/${kept}` };
    const { tools } = this.config;
    if (!hasChartSkill(tools.skills))
      throw new Refused(
        503,
        'Your media skills are too old for this. In Claude Code: /plugin update media@claude-skills',
      );
    const { files } = await this.get(`/v2/charts/${encodeURIComponent(chart)}`, chartSchema);
    const url = files?.[0]?.url;
    if (!url)
      throw new Refused(404, 'ChartFox has no file for this chart. Open it on chartfox.org.');
    mkdirSync(root, { recursive: true });
    const step = { signal: AbortSignal.timeout(90_000), say: () => {} };
    const [got] = await fetchCharts(tools, root, [{ name, url }], step);
    // Its address stays here, even when it fails.
    if (!got?.ok)
      throw new Refused(502, 'This chart could not be read from ChartFox. Try again later.');
    if (!this.account) {
      rmSync(root, { recursive: true, force: true });
      throw notConnected();
    }
    return { root, file: got.picture };
  }
}
