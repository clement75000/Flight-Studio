// The built app in a fresh folder of its own, with the stand-ins.
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const data = resolve(process.env.E2E_DATA ?? '.data/e2e');
rmSync(data, { recursive: true, force: true });
Object.assign(process.env, {
  FS_MOCK: '1',
  FS_DATA: data,
  FS_ENCODER: 'libx264',
  FS_SKILLS: resolve('tests/fakes/skills'),
  FS_CLAUDE: resolve('tests/fakes/claude.mjs'),
  FS_TAKES: resolve('tests/fakes/takes'),
  FS_PYTHON: resolve('tests/fakes/python.mjs'),
});
await import('../dist/server.js');
