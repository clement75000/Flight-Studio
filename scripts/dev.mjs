// The server and the page, both reloading. --mock: a pretend simulator, skills and Claude, in .data/mock.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const mock = process.argv.includes('--mock');
const port = process.env.FS_PORT ?? (mock ? '4490' : '4480');
const webPort = Number(process.env.FS_WEB_PORT ?? (mock ? 5490 : 5480));
const env = {
  ...process.env,
  FS_PORT: port,
  FS_WEB_PORT: String(webPort),
  ...(mock
    ? {
        FS_MOCK: '1',
        FS_DATA: resolve('.data/mock'),
        FS_LIBRARY: resolve('.data/mock/flights'),
        FS_SKILLS: resolve('tests/fakes/skills'),
        FS_CLAUDE: resolve('tests/fakes/claude.mjs'),
        FS_ENCODER: 'libx264',
        FS_TAKES: resolve('tests/fakes/takes'),
        FS_PYTHON: resolve('tests/fakes/python.mjs'),
      }
    : {}),
};
const api = spawn(
  process.execPath,
  ['--import', 'tsx', '--watch', '--watch-preserve-output', 'apps/server/src/main.ts'],
  { env, stdio: 'inherit' },
);
const web = await createServer({
  root: 'apps/web',
  server: {
    port: webPort,
    strictPort: true,
    host: '127.0.0.1',
    proxy: { '^/(api|media|health)': { target: `http://127.0.0.1:${port}`, changeOrigin: false } },
  },
});
await web.listen();
console.log(
  `Page: http://127.0.0.1:${webPort}/ (sign in once with the address the server prints: the cookie is shared)`,
);
const quit = () => {
  api.kill();
  void web.close().then(() => process.exit());
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
