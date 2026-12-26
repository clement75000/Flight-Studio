import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ENCODE, ffmpeg, opt } from './ff.mjs';

const dir = process.argv[2];
const skip = (opt('--skip') ?? '').split(',');
mkdirSync(join(dir, 'segments'), { recursive: true });
for (const take of readdirSync(join(dir, 'video')).filter((t) => !skip.includes(t))) {
  const v = join(dir, 'video', take);
  ffmpeg([
    '-i',
    join(v, 'game.mkv'),
    '-i',
    join(v, 'game.wav'),
    '-shortest',
    ...ENCODE,
    join(dir, 'segments', `${take}.game.mp4`),
  ]);
  copyFileSync(join(dir, 'segments', `${take}.game.mp4`), join(dir, 'segments', `${take}.mp4`));
  ffmpeg(['-i', join(v, 'app.mkv'), ...ENCODE, join(dir, 'segments', `${take}.pip.mp4`)]);
}
