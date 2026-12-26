import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENCODE, ffmpeg, opt } from './ff.mjs';

const grid = process.argv[2] === 'grid';
const argv = grid ? process.argv.slice(1) : process.argv;
const project = resolve(argv[2]);
const { clips } = JSON.parse(readFileSync(resolve(argv[3]), 'utf8'));
const work = join(project, 'edit', 'short');
mkdirSync(work, { recursive: true });
const nn = (i) => String(i).padStart(2, '0');
const inside = clips.map((c) => c.layout !== 'full' || c.inside === true);
if (inside.filter((x, i) => x && !inside[i - 1]).length > 1)
  throw new Error('2 inside sequences (app or cockpit), at most 1 in a short');
const game = (c) => join(project, 'segments', `${c.seg}.game.mp4`);
if (grid) {
  for (const [i, c] of clips.entries())
    if (c.layout === 'full')
      ffmpeg([
        '-ss',
        String(c.in),
        '-i',
        game(c),
        '-frames:v',
        '1',
        join(work, `grid-${nn(i)}.png`),
      ]);
  process.exit();
}
for (const [i, c] of clips.entries()) {
  if (c.layout === 'full' && c.subject?.length !== 4)
    throw new Error(`clip ${i}: a "full" clip needs "subject": [x0, y0, x1, y1]`);
  if (c.layout !== 'full' && !existsSync(join(project, 'video', c.seg, 'app.mkv')))
    throw new Error(`clip ${i}: no app`);
  const time = ['-ss', String(c.in), '-t', String(c.out - c.in)];
  const size = ['-vf', 'crop=ih*9/16:ih,scale=180:320,setsar=1'];
  ffmpeg([...time, '-i', game(c), ...size, ...ENCODE, join(work, `p${nn(i)}.mp4`)]);
  console.log(`clip ${i} ${c.seg} ${c.in}-${c.out} (${(c.out - c.in).toFixed(1)} s) ${c.layout}`);
}
writeFileSync(join(work, 'join.txt'), clips.map((_, i) => `file 'p${nn(i)}.mp4'`).join('\n'));
ffmpeg(['-f', 'concat', '-i', join(work, 'join.txt'), '-c', 'copy', opt('--out')]);
