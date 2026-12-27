import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { Storage } from './storage';
import { Studio } from './studio';
import { Usage } from './usage';
import { install } from '@flight-studio/media';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env['FS_PORT'] ?? 4480);
// Built: server.js, recorder.js and web/ side by side. From source: tsx runs the recorder too.
const built = existsSync(join(here, 'recorder.js'));
const root = built ? join(here, '..') : join(here, '..', '..', '..');
const recorder = built
  ? [process.execPath, join(here, 'recorder.js')]
  : [
      process.execPath,
      '--import',
      import.meta.resolve('tsx'),
      join(root, 'apps', 'recorder', 'src', 'main.ts'),
    ];
const web = built ? join(here, 'web') : join(root, 'dist', 'web');
const version = (
  JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
).version;

const config = new Config(root);
const address = `http://127.0.0.1:${port}/?key=${config.key}`;
const browse = (url: string) => {
  if (process.platform === 'win32' && !config.mock)
    spawn('rundll32', ['url.dll,FileProtocolHandler', url], {
      stdio: 'ignore',
      detached: true,
    }).unref();
};
const open = (url: string) => {
  if (process.argv.includes('--open')) browse(url);
};

const running = await fetch(`http://127.0.0.1:${port}/health`, {
  signal: AbortSignal.timeout(1000),
})
  .then((r) => r.json() as Promise<{ app?: string }>)
  .catch(() => null);
if (running?.app === 'flight-studio') {
  console.log('Flight-Studio is already running.');
  open(address);
  process.exit(0);
}

const events = new Events();
const changed = () => {
  events.send('state');
};
const flights = new Flights(config);
const chartFox = new ChartFox(config, changed, browse);
const studio = new Studio(config, flights, (f, kinds, signal) =>
  chartFox.official(f, kinds, signal),
);
const chats = new Chats(config, flights, (e) => {
  events.chat(e);
});
const jobs: Jobs = new Jobs(
  () => recordings.on,
  (flight, turn) => {
    changed();
    if (turn) events.send(flight);
  },
);
const usage = new Usage(config, flights);
const landing = new Landing({ config, flights, jobs, studio, chats, usage });
const recordings: Recordings = new Recordings(config, flights, recorder, changed, (r) => {
  landing.ended(r);
  void jobs.next();
  events.send(r.flight);
});
const director = new Director(config, flights, recordings, changed);
const remote: Remote = new Remote(config, port, (door) => appRoutes(door, parts, events, false));
const links = new Links({
  config,
  recordings,
  director,
  remote,
  watched: () => events.size > 0,
  changed: () => {
    events.send('state');
  },
});
const origins = [
  port,
  ...(process.env['FS_WEB_PORT'] ? [Number(process.env['FS_WEB_PORT'])] : []),
].flatMap((n) => [`http://127.0.0.1:${n}`, `http://localhost:${n}`]);
const parts: Parts = {
  config,
  flights,
  jobs,
  recordings,
  studio,
  chats,
  landing,
  usage,
  director,
  remote,
  links,
  storage: new Storage(config, flights, jobs, recordings),
  chartFox,
  install,
  web,
  version,
  origins,
};
const app = await makeServer(parts, events);
await app.listen({ host: '127.0.0.1', port });
await remote.apply();
// Work cut short by closing the app goes on.
landing.resume();
console.log(`Flight-Studio ${version} is running. Open ${address}`);
open(address);

// Closing the app ends its jobs, never a recording.
const quit = () => {
  jobs.stopAll();
  links.close();
  chartFox.end();
  director.close();
  events.close();
  void Promise.all([remote.close(), app.close()]).then(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
