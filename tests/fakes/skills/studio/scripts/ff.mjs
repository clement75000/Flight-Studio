import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const ffmpeg = (args) => execFileSync(process.env.FFMPEG, ['-v', 'error', '-y', ...args]);
export const duration = (f) =>
  Number(
    execFileSync(
      process.env.FFPROBE,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f],
      { encoding: 'utf8' },
    ),
  );
export const opt = (name) =>
  process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;
export const ENCODE = [
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-ar',
  '48000',
  '-ac',
  '2',
];
export function sceneCuts(file) {
  writeFileSync(`${file}.cuts.json`, JSON.stringify({ cuts: [] }));
  return [];
}
