import { pathToFileURL } from 'node:url';
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Health } from '@flight-studio/core';
import { run } from './run';

interface Checked {
  readonly v: { duration: number; realFps: number; freezes: { at: number; ms: number }[] };
  readonly gaps: number;
}
export interface Measured {
  readonly health: Health;
  readonly freezes: { at: number; ms: number }[];
}

/** Measures a take with the sim-session skill's own check, and says what it means. */
export async function measure(
  skills: string,
  ffprobe: string,
  take: string,
  folder: string,
): Promise<Measured> {
  // In a process of its own: it reads the whole take, and the app must answer meanwhile.
  const wav = join(folder, 'game.wav');
  const heard = existsSync(wav) && statSync(wav).size > 5000;
  const module = pathToFileURL(join(skills, 'sim-session', 'scripts', 'check-take.mjs')).href;
  const code = `const m = await import(${JSON.stringify(module)}); const [, video, wav, ffprobe] = process.argv; console.log('\\n' + JSON.stringify({ v: m.checkVideo(video, { ffprobe }), gaps: wav ? m.checkSound(wav).gaps.length : 0 }));`;
  const out = await run(process.execPath, [
    '--input-type=module',
    '-e',
    code,
    join(folder, 'game.mkv'),
    heard ? wav : '',
    ffprobe,
  ]);
  const { v, gaps } = JSON.parse(out.trim().split('\n').at(-1) ?? '') as Checked;
  return {
    health: judge(take, v.duration, v.realFps, v.freezes, gaps, heard ? peakDb(wav) : null),
    freezes: v.freezes,
  };
}

export function judge(
  take: string,
  seconds: number,
  fps: number,
  freezes: readonly { ms: number }[],
  soundGaps: number,
  soundLevel: number | null,
): Health {
  const frozen = freezes.reduce((a, f) => a + f.ms, 0) / 1000;
  const share = seconds > 0 ? frozen / seconds : 1;
  const silent = soundLevel === null || soundLevel < -60;
  const verdict =
    seconds < 1 || share > 0.03 || fps < 20 || soundGaps > seconds / 10
      ? 'poor'
      : share > 0.005 || silent || soundGaps > 0
        ? 'fair'
        : 'good';
  const picture =
    frozen < 0.05
      ? 'The picture never froze'
      : `The picture stood still for ${frozen.toFixed(1)} s in all, ${freezes.length} time${freezes.length === 1 ? '' : 's'}`;
  const sound =
    soundLevel === null
      ? 'there is no sound'
      : silent
        ? 'the sound is silent: check the sound device'
        : soundGaps
          ? `the sound has ${soundGaps} gap${soundGaps === 1 ? '' : 's'}`
          : 'the sound is clean';
  return {
    take,
    seconds,
    fps: Math.round(fps * 10) / 10,
    freezes: freezes.length,
    frozenSeconds: Math.round(frozen * 10) / 10,
    soundGaps,
    soundLevel,
    verdict,
    text: `${picture}, and ${sound}.`,
  };
}

/** Peak level of a 16-bit WAV in dB below full scale, sampled through the file. */
export function peakDb(file: string): number {
  const size = statSync(file).size;
  const fd = openSync(file, 'r');
  try {
    let peak = 0;
    const buf = Buffer.alloc(1 << 16);
    const blocks = Math.min(400, Math.ceil(size / buf.length));
    for (let i = 0; i < blocks; i++) {
      const pos = 44 + Math.floor(((size - 44) * i) / blocks / 4) * 4;
      const n = readSync(fd, buf, 0, buf.length, pos);
      for (let k = 0; k + 1 < n; k += 2) peak = Math.max(peak, Math.abs(buf.readInt16LE(k)));
    }
    return peak === 0 ? -100 : Math.round(20 * Math.log10(peak / 32768));
  } finally {
    closeSync(fd);
  }
}
