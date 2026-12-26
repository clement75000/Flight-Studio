import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ENCODE, duration, ffmpeg, opt } from './ff.mjs';

const [, , project, src] = process.argv;
mkdirSync(join(project, 'segments'), { recursive: true });
ffmpeg([
  '-i',
  src,
  '-f',
  'lavfi',
  '-i',
  'anullsrc=r=48000:cl=stereo',
  '-vf',
  'scale=640:360,fps=30',
  '-map',
  '0:v',
  '-map',
  '0:a:0?',
  '-map',
  '1:a',
  '-t',
  String(duration(src)),
  ...ENCODE,
  join(project, 'segments', `${opt('--name')}.game.mp4`),
]);
copyFileSync(
  join(project, 'segments', `${opt('--name')}.game.mp4`),
  join(project, 'segments', `${opt('--name')}.mp4`),
);
