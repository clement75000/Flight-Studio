// Builds the app into dist/: server.js, recorder.js and web/. Everything it needs is inside.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import { build as web } from 'vite';

rmSync('dist', { recursive: true, force: true });
await Promise.all([
  build({
    entryPoints: { server: 'apps/server/src/main.ts', recorder: 'apps/recorder/src/main.ts' },
    outdir: 'dist',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    legalComments: 'linked',
    // The app's name at ChartFox (ADR 0018). Without one, its panel says that this version can't sign in.
    define: { BUILT_CHARTFOX_ID: JSON.stringify(process.env.CHARTFOX_CLIENT_ID ?? '') },
    // Some CommonJS packages inside ask for `require`.
    banner: {
      js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
    },
  }),
  web({
    root: 'apps/web',
    logLevel: 'warn',
    build: { outDir: '../../dist/web', emptyOutDir: true },
  }),
]);
console.log('Built into dist/');
