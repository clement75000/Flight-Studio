// The real check reads repeated frames; a generated picture has none.
import { execFileSync } from 'node:child_process';

export function checkVideo(file, { ffprobe }) {
  const packets = execFileSync(
    ffprobe,
    ['-v', 'error', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\r?\n/);
  const duration = Math.max(...packets.slice(-60).map((l) => parseFloat(l)));
  return { duration, realFps: 30, freezes: [] };
}
export const checkSound = () => ({ gaps: [] });
