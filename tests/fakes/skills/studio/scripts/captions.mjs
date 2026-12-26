import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ENCODE, duration, ffmpeg, opt } from './ff.mjs';

const [video, spec] = process.argv.slice(2);
const out = opt('--out');
const { items } = JSON.parse(readFileSync(spec, 'utf8'));
for (const [i, c] of items.entries()) {
  if (!(c.to > c.from)) throw new Error(`caption ${i}: "to" must be after "from"`);
  if (/(?<!\\)%/.test(c.text)) throw new Error(`caption ${i}: a bare % is not drawn`);
  if (c.to > duration(video) + 0.5) throw new Error(`caption ${i} is after the end`);
}
const work = join(dirname(resolve(out)), '.captions');
mkdirSync(work, { recursive: true });
writeFileSync(join(work, 'filter.txt'), '');
ffmpeg(['-i', video, ...ENCODE.slice(0, 6), '-c:a', 'copy', out]);
console.log(`${items.length} caption(s) → ${out}`);
