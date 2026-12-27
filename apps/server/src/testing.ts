import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { ChatEvent, FlightView, Job, LandingChoice, SetupId } from '@flight-studio/core';
import { ChartFox } from './chartfox';
import { Chats } from './chats';
import { Config } from './config';
import { Director } from './director';
import { Flights } from './flights';
import { appRoutes, Events, makeServer, type Parts } from './http';
import { Jobs } from './jobs';
import { Landing } from './landing';
import { Links } from './links';
import { Recordings } from './recording';
import { Remote } from './remote';
import type { Installer } from './setup';
import { Storage } from './storage';
import { Studio } from './studio';
import { Usage } from './usage';

const root = resolve(import.meta.dirname, '../../..');
const HOST = '127.0.0.1:4480';
type Answer<T> = { status: number; body: T; type: string };

/** A whole server in its own folder, with the stand-ins for the simulator, the skills and Claude. */
export class TestServer {
  readonly tmp = mkdtempSync(join(tmpdir(), 'flight-studio-'));
  app!: FastifyInstance;
  config!: Config;
  flights!: Flights;
  jobs!: Jobs;
  recordings!: Recordings;
  director!: Director;
  remote!: Remote;
  links!: Links;
  studio!: Studio;
  landing!: Landing;
  chartFox!: ChartFox;
  /** What was asked to be installed. Nothing is: a test says what it does. */
  readonly installed: SetupId[] = [];
  install: Installer = () => Promise.resolve();
  parts!: Parts;
  /** What Claude does by itself after a recording. Off, so a test asks for what it is about. */
  byItself: LandingChoice = 'nothing';
  /** Whether it looks for the charts first. */
  findsCharts = false;
  /** A second server over the same folders, with other parts. */
  server!: (other: Partial<Parts>) => Promise<FastifyInstance>;
  /** Whether a page is open. */
  watched = true;
  /** What open pages were told about conversations. */
  readonly told: ChatEvent[] = [];

  async start(): Promise<this> {
    const library = join(this.tmp, 'flights');
    mkdirSync(library, { recursive: true });
    mkdirSync(join(this.tmp, 'web'), { recursive: true });
    writeFileSync(join(this.tmp, 'web', 'index.html'), '<title>Flight-Studio</title>');
    Object.assign(process.env, {
      FS_MOCK: '1',
      FS_DATA: join(this.tmp, 'data'),
      FS_LIBRARY: library,
      FS_ENCODER: 'libx264',
      FS_SKILLS: join(root, 'tests/fakes/skills'),
      FS_CLAUDE: join(root, 'tests/fakes/claude.mjs'),
      FS_TAKES: join(root, 'tests/fakes/takes'),
      FS_PYTHON: join(root, 'tests/fakes/python.mjs'),
    });
    this.config = new Config(root);
    this.config.save({ landing: this.byItself, charts: this.findsCharts });
    const flights = (this.flights = new Flights(this.config));
    const chartFox = (this.chartFox = new ChartFox(this.config, () => {}));
    const studio = (this.studio = new Studio(this.config, flights, (f, kinds, signal) =>
      chartFox.official(f, kinds, signal),
    ));
    const chats = new Chats(this.config, flights, (e) => {
      this.told.push(e);
    });
    this.jobs = new Jobs(
      () => this.recordings.on,
      () => {},
    );
    const usage = new Usage(this.config, flights);
    this.landing = new Landing({
      config: this.config,
      flights,
      jobs: this.jobs,
      studio,
      chats,
      usage,
    });
    this.recordings = new Recordings(
      this.config,
      flights,
      [process.execPath, '--import', 'tsx', join(root, 'apps/recorder/src/main.ts')],
      () => {},
      (r) => {
        this.landing.ended(r);
        void this.jobs.next();
      },
    );
    this.director = new Director(this.config, flights, this.recordings, () => {});
    this.remote = new Remote(this.config, 4481, (app) =>
      appRoutes(app, parts, new Events(), false),
    );
    this.links = new Links({
      config: this.config,
      recordings: this.recordings,
      director: this.director,
      remote: this.remote,
      watched: () => this.watched,
      changed: () => {},
    });
    const parts: Parts = (this.parts = {
      config: this.config,
      flights,
      jobs: this.jobs,
      recordings: this.recordings,
      studio,
      chats,
      landing: this.landing,
      usage,
      director: this.director,
      remote: this.remote,
      links: this.links,
      storage: new Storage(this.config, flights, this.jobs, this.recordings),
      chartFox,
      install: (id, o) => {
        this.installed.push(id);
        return this.install(id, o);
      },
      web: join(this.tmp, 'web'),
      version: 'test',
      origins: [`http://${HOST}`],
    });
    this.server = (other) => makeServer({ ...parts, ...other }, new Events());
    this.app = await this.server({});
    return this;
  }
  async stop() {
    this.recordings.close();
    this.links.close();
    this.chartFox.end();
    this.director.close();
    await this.remote.close();
    await this.app.close();
  }
  /** Also ends a recording that a failed or skipped test left on: its recorder outlives the server. */
  async clear() {
    if (this.recordings.on) {
      await this.call('POST', '/api/record/stop', {});
      await until(() => !this.recordings.on);
    }
    await this.stop();
    rmSync(this.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  get headers(): Record<string, string> {
    return {
      host: HOST,
      origin: `http://${HOST}`,
      cookie: `flight_studio=${this.config.key}`,
    };
  }
  async call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: object,
    headers: Record<string, string> = {},
  ): Promise<Answer<T>> {
    const r = await this.app.inject({
      method,
      url,
      headers: {
        ...this.headers,
        ...headers,
      },
      ...(body ? { payload: body } : {}),
    });
    let parsed: unknown = null;
    try {
      parsed = r.json();
    } catch {
      /* not JSON */
    }
    return { status: r.statusCode, body: parsed as T, type: String(r.headers['content-type']) };
  }
  view = async (id: string) => (await this.call<FlightView>('GET', `/api/flights/${id}`)).body;
  /** Runs a job to its end. */
  async run(id: string, kind: string, text = ''): Promise<Job> {
    const { id: job } = (await this.call<Job>('POST', `/api/flights/${id}/do/${kind}`, { text }))
      .body;
    return until(() =>
      this.jobs.list.find((j) => j.id === job && !['waiting', 'running'].includes(j.state)),
    );
  }
  /** Waits for the footage; a job that failed says why at once. */
  ready = (id: string) =>
    until(async () => {
      const failed = this.jobs.list.find((j) => j.flight === id && j.state === 'failed');
      if (failed) throw new Error(failed.error);
      const v = await this.view(id);
      return v.stage === 'ready' && v;
    });
}

export async function until<T>(
  what: () => T | null | false | undefined | Promise<T | null | false | undefined>,
  ms = 25_000,
): Promise<T> {
  for (
    const end = Date.now() + ms;
    Date.now() < end;
    await new Promise((r) => setTimeout(r, 100))
  ) {
    const v = await what();
    if (v) return v;
  }
  throw new Error('It did not happen in time');
}
