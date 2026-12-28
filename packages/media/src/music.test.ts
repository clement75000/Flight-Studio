import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { joinMusic } from './music';
import { duration } from './prepare';
import { findFfmpeg, probeOf } from './tools';

const dir = mkdtempSync(join(tmpdir(), 'flight-studio-music-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

it('joins pieces to the length of the film, every time', async () => {
  const ffmpeg = findFfmpeg() ?? 'ffmpeg';
  const tools = { ffmpeg, ffprobe: probeOf(ffmpeg), skills: '', encoder: 'libx264' as const };
  const piece = (name: string, seconds: number) => {
    const file = join(dir, name);
    execFileSync(ffmpeg, [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-ac', '2', file],
    ]);
    return { file, seconds, gain: 0, in: 0, out: 0 };
  };
  // The second one ends before the film does: silence follows.
  const pieces = [
    { ...piece('one.wav', 7), at: 0, out: 3 },
    { ...piece('two.wav', 4), at: 4.3, in: 0.8 },
  ];
  // Padding the end made ffmpeg hang about every other time, or left the silence out now and then.
  const step = { say: () => {}, signal: AbortSignal.timeout(20_000) };
  const outs = Array.from({ length: 16 }, (_, i) => join(dir, `out-${i}.wav`));
  for (let i = 0; i < outs.length; i += 4)
    await Promise.all(outs.slice(i, i + 4).map((o) => joinMusic(tools, pieces, 10.321, o, step)));
  for (const o of outs) expect(await duration(tools, o)).toBeCloseTo(10.321, 2);
}, 40_000);
