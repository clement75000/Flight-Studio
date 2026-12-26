import { join } from 'node:path';
import { z } from 'zod';
import { readJson } from './config';

const found = z.object({ cuts: z.array(z.number()) });
/** When the camera changes in a segment, as the edit engine's scan left it beside the video. */
export function cameraChanges(folder: string, seg: string): number[] {
  const r = found.safeParse(readJson(join(folder, 'segments', `${seg}.game.mp4.cuts.json`)));
  return r.success ? r.data.cuts : [];
}
