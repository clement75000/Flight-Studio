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

/** Put in when the app is built. It names the app, and is no secret. */
declare const BUILT_CHARTFOX_ID: string | undefined;
const clientId = (): string =>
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
const keptSchema = z.object({
  access: z.string(),
  refresh: z.string(),
  until: z.number(),
  name: z.string(),
});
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
  meta: z.object({ last_page: z.number().default(1) }).default({ last_page: 1 }),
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
  readonly state: string;
  readonly verifier: string;
  readonly address: string;
  readonly server: Server;
  readonly timer: NodeJS.Timeout;
}
const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><p>${text}</p>`;

/**
 * The user's own ChartFox account (ADR 0018). It signs in as desktop apps do: in the browser, with an answer that
 * is taken once, on this PC only. What ChartFox shows is for looking at in the app: it is kept outside the flights,
 * never goes into a film or to Claude, and is deleted with the account.
 */
export class ChartFox {
  private waiting: Waiting | null = null;
  private problem = '';
  private refreshing: Promise<string> | null = null;
  constructor(
    private readonly config: Config,
    private readonly changed: () => void,
    private readonly browser: (url: string) => void = () => {},
  ) {}
  private get sites(): { api: string; port: number } {
    const test = this.config.mock ? process.env['FS_CHARTFOX'] : undefined;
    return {
      api: test ?? 'https://api.chartfox.org',
      port: test ? Number(process.env['FS_CHARTFOX_PORT'] ?? PORT) : PORT,
    };
  }
  private readonly file = () => join(this.config.data, 'chartfox.json');
  private readonly home = () => join(this.config.data, 'chartfox');
  private get account(): z.infer<typeof keptSchema> | null {
    const r = keptSchema.safeParse(readJson(this.file()));
    return r.success ? r.data : null;
  }
  view(): ChartFoxView {
    const { account, waiting, problem } = this;
    return {
      state: account ? 'on' : waiting ? 'waiting' : clientId() ? 'off' : 'unable',
      name: account?.name ?? '',
      address: waiting?.address ?? '',
      problem,
    };
  }

  // Signing in -----------------------------------------------------------------------------------
  async connect(): Promise<ChartFoxView> {
    const client = clientId();
    if (!client) throw new Refused(409, 'This version of Flight-Studio can’t sign in to ChartFox.');
    this.end();
    this.problem = '';
    const { api, port } = this.sites;
    const back = `http://127.0.0.1:${port}/chartfox`;
    const [state, verifier] = [randomBytes(32), randomBytes(48)].map((b) =>
      b.toString('base64url'),
    );
    if (!state || !verifier) throw new Error('No random numbers');
    const address = `${api}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: client,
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
      const w = this.waiting;
      const given = Buffer.from(url.searchParams.get('state') ?? '');
      const ours = Buffer.from(state);
      if (
        q.method !== 'GET' ||
        q.headers.host !== `127.0.0.1:${port}` ||
        url.pathname !== '/chartfox' ||
        w?.state !== state ||
        given.length !== ours.length ||
        !timingSafeEqual(given, ours)
      ) {
        say(400, 'Flight-Studio', 'This is not the answer Flight-Studio waits for.');
        return;
      }
      // Taken once, whatever comes of it.
      this.end();
      const code = url.searchParams.get('code');
      void (code ? this.enter(client, back, verifier, code) : Promise.reject(new Error('refused')))
        .then(() => {
          say(200, 'Connected', 'Flight-Studio is connected to ChartFox. You can close this page.');
        })
        .catch((e: unknown) => {
          this.problem = code
            ? `ChartFox did not let Flight-Studio in: ${said(e)}`
            : 'You did not allow it on ChartFox, so nothing is connected.';
          say(
            200,
            'Not connected',
            'Flight-Studio is not connected to ChartFox. Go back to it to try again.',
          );
        })
        .finally(this.changed);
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
    const timer = setTimeout(() => {
      this.end();
      this.problem = 'Nobody signed in within five minutes. Try again.';
      this.changed();
    }, WAIT_MS);
    timer.unref();
    this.waiting = { state, verifier, address, server, timer };
    this.browser(address);
    return this.view();
  }
  /** Stops waiting for an answer. */
  end(): void {
    const w = this.waiting;
    this.waiting = null;
    if (!w) return;
    clearTimeout(w.timer);
    w.server.close();
  }
  private async enter(client: string, back: string, verifier: string, code: string) {
    const t = await this.ask({
      grant_type: 'authorization_code',
      ...{ client_id: client, redirect_uri: back, code_verifier: verifier, code },
    });
    if (!t.refresh_token) throw new Error('it gave no lasting access');
    const user = await this.read(
      '/v2/user',
      t.access_token,
      z.object({ full_name: z.string() }),
    ).catch(() => null);
    this.keep(t, t.refresh_token, (user?.full_name ?? '').slice(0, 100));
  }
  private keep(t: z.infer<typeof tokenSchema>, refresh: string, name: string): void {
    writeWhole(
      this.file(),
      JSON.stringify({
        ...{ access: t.access_token, refresh, name },
        until: Date.now() + t.expires_in * 1000,
      }),
    );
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
  /** Forgets the account, and everything that came from it. */
  disconnect(): void {
    this.end();
    this.problem = '';
    rmSync(this.file(), { force: true });
    rmSync(this.home(), { recursive: true, force: true });
  }

  // Asking ---------------------------------------------------------------------------------------
  private async token(): Promise<string> {
    const now = this.account;
    if (!now) throw new Refused(409, 'ChartFox is not connected.');
    if (now.until > Date.now() + 30_000) return now.access;
    // Several may ask at once, and a renewal may only work the first time.
    return (this.refreshing ??= this.renew(now).finally(() => {
      this.refreshing = null;
    }));
  }
  private async renew(now: z.infer<typeof keptSchema>): Promise<string> {
    try {
      const t = await this.ask({
        grant_type: 'refresh_token',
        client_id: clientId(),
        refresh_token: now.refresh,
      });
      // Disconnected meanwhile: it must not come back.
      if (!this.account) throw new Refused(409, 'ChartFox is not connected.');
      this.keep(t, t.refresh_token ?? now.refresh, now.name);
      return t.access_token;
    } catch (e) {
      if (e instanceof Refused && [400, 401, 403].includes(e.status)) this.signedOut();
      throw e;
    }
  }
  private signedOut(): never {
    this.disconnect();
    this.problem = 'ChartFox signed this PC out. Connect it again.';
    this.changed();
    throw new Refused(409, this.problem);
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
    const token = await this.token();
    try {
      return await this.read(path, token, schema);
    } catch (e) {
      if (e instanceof Refused && e.status === 401) this.signedOut();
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
      last = r.meta.last_page;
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
    if (!this.account) throw new Refused(409, 'ChartFox is not connected.');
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
      throw new Refused(409, 'ChartFox is not connected.');
    }
    return { root, file: got.picture };
  }
}
