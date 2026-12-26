import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chats } from './chats';
import { Config } from './config';
import { Director } from './director';
import { Flights } from './flights';
import { appRoutes, Events, makeServer, type Parts } from './http';
import { Jobs } from './jobs';
import { Links } from './links';
import { Recordings } from './recording';
import { Remote } from './remote';
import { Storage } from './storage';
import { Studio } from './studio';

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
const open = (url: string) => {
  if (process.argv.includes('--open') && process.platform === 'win32')
    spawn('rundll32', ['url.dll,FileProtocolHandler', url], {
      stdio: 'ignore',
      detached: true,
    }).unref();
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
const studio = new Studio(config, flights);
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
const recordings: Recordings = new Recordings(config, flights, recorder, changed, (r) => {
  if (!r.test && r.state !== 'starting')
    try {
      jobs.add(r.flight, 'prepare', (s) => studio.prepare(r.flight, s));
    } catch {
      /* already waiting */
    }
  void jobs.next();
  events.send(r.flight);
});
const director = new Director(config, flights, recordings, changed);
const remote: Remote = new Remote(
  config,
  Number(process.env['FS_REMOTE_PORT'] ?? port + 1),
  (door) => appRoutes(door, parts, events, false),
);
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
  director,
  remote,
  links,
  storage: new Storage(config, flights, jobs, recordings),
  web,
  version,
  origins,
};
const app = await makeServer(parts, events);
await app.listen({ host: '127.0.0.1', port });
await remote.apply();
// Work cut short by closing the app goes on.
for (const id of flights.unprepared()) jobs.add(id, 'prepare', (s) => studio.prepare(id, s));
console.log(`Flight-Studio ${version} is running. Open ${address}`);
open(address);

// Closing the app ends its jobs, never a recording.
const quit = () => {
  jobs.stopAll();
  links.close();
  director.close();
  events.close();
  void Promise.all([remote.close(), app.close()]).then(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
