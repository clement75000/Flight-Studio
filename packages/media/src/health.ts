import { pathToFileURL } from 'node:url';
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Health } from '@flight-studio/core';
import { run } from './run';

interface Freeze {
  readonly at: number;
  readonly ms: number;
}
/** A silence in the sound: where it starts and how long it is, in seconds. */
type Gap = readonly [number, number];
interface Checked {
  readonly v: { duration: number; realFps: number; freezes: Freeze[] };
  readonly gaps: Gap[];
}
export interface Measured {
  readonly health: Health;
  readonly freezes: readonly Freeze[];
}

/** One frame of the video as it was encoded: seconds, bytes, and whether it holds the whole picture. */
export interface Packet {
  readonly at: number;
  readonly size: number;
  readonly key: boolean;
}
export const packetsOf = (csv: string): Packet[] =>
  csv
    .split(/\r?\n/)
    .map((l) => l.split(','))
    .filter(([at, size]) => Number.isFinite(Number.parseFloat(at ?? '')) && size)
    .map(([at, size, flags]) => ({
      at: Number(at),
      size: Number(size),
      key: flags?.startsWith('K') === true,
    }))
    .sort((a, b) => a.at - b.at);

/** Smaller than this, a frame repeats the one before (the skill's check counts the same way). */
const REPEAT_BYTES = 400;
/** A frame smaller than this share of a whole picture shows next to no movement. */
const MOVES = 1 / 50;
/** With less movement than this share of the take, its smoothness says nothing. */
const TOO_STILL = 0.05;

/**
 * The skill counts every run of repeated frames as a freeze, and so a view in which nothing moves too, such as a parked
 * cockpit. One that can be seen starts while the picture moves and ends with a jump. `fps` is that of the seconds with
 * movement, or null when there are too few.
 */
export function seenFreezes(
  packets: readonly Packet[],
  all: readonly Freeze[],
): { freezes: Freeze[]; fps: number | null } {
  const keys = packets.filter((p) => p.key).map((p) => p.size);
  const whole = keys.sort((a, b) => a - b)[Math.floor(keys.length / 2)] ?? 0;
  const moves = (p: Packet | undefined) => p !== undefined && !p.key && p.size >= whole * MOVES;

  let i = 0;
  const freezes = all.filter((f) => {
    while (i < packets.length && (packets[i]?.at ?? 0) < f.at - 0.005) i++;
    let moved = false;
    for (let k = i; k >= 0 && (packets[k]?.at ?? 0) >= f.at - 1; k--) moved ||= moves(packets[k]);
    let end = i;
    while (end < packets.length && (packets[end]?.at ?? 0) < f.at + f.ms / 1000 - 0.005) end++;
    // A whole picture is written every few seconds, changed or not: the frame after it tells.
    if (packets[end]?.key) end++;
    return moved && moves(packets[end]);
  });

  const seconds = new Map<number, { frames: number; moves: boolean }>();
  for (const p of packets) {
    const s = seconds.get(Math.floor(p.at)) ?? { frames: 0, moves: false };
    if (p.size >= REPEAT_BYTES) s.frames++;
    s.moves ||= moves(p);
    seconds.set(Math.floor(p.at), s);
  }
  const moving = [...seconds.values()].filter((s) => s.moves);
  return {
    freezes,
    fps:
      moving.length === 0 || moving.length < seconds.size * TOO_STILL
        ? null
        : moving.reduce((n, s) => n + s.frames, 0) / moving.length,
  };
}

const EDGE_S = 0.002;
const HEARD = 30; // of 32768: about 60 dB below full scale
/** The gaps that cut the sound off, on both sides. Sound that fades away and comes back was only quiet. */
export function heardGaps(wav: string, gaps: readonly Gap[]): Gap[] {
  const fd = openSync(wav, 'r');
  try {
    const head = Buffer.alloc(44);
    readSync(fd, head, 0, 44, 0);
    const channels = head.readUInt16LE(22);
    const rate = head.readUInt32LE(24);
    const buf = Buffer.alloc(Math.round(EDGE_S * rate) * channels * 2);
    const heard = (from: number) => {
      const n = readSync(fd, buf, 0, buf.length, 44 + Math.max(0, from) * channels * 2);
      for (let k = 0; k + 1 < n; k += 2) if (Math.abs(buf.readInt16LE(k)) > HEARD) return true;
      return false;
    };
    return gaps.filter(([at, length]) => {
      const start = Math.round(at * rate);
      return heard(start - Math.round(EDGE_S * rate)) && heard(start + Math.round(length * rate));
    });
  } finally {
    closeSync(fd);
  }
}

/** Measures a take with the sim-session skill's own check, leaves out what nobody sees or hears, and says what it means. */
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
  const code = `const m = await import(${JSON.stringify(module)}); const [, video, wav, ffprobe] = process.argv; console.log('\\n' + JSON.stringify({ v: m.checkVideo(video, { ffprobe }), gaps: wav ? m.checkSound(wav).gaps : [] }));`;
  const video = join(folder, 'game.mkv');
  const out = await run(process.execPath, [
    '--input-type=module',
    '-e',
    code,
    video,
    heard ? wav : '',
    ffprobe,
  ]);
  const { v, gaps } = JSON.parse(out.trim().split('\n').at(-1) ?? '') as Checked;
  const list = '-v error -select_streams v:0 -show_entries packet=pts_time,size,flags -of csv=p=0';
  const { freezes, fps } = seenFreezes(
    packetsOf(await run(ffprobe, [...list.split(' '), video])),
    v.freezes,
  );
  const cuts = heard ? heardGaps(wav, gaps).length : 0;
  return {
    health: judge(take, v.duration, fps, freezes, cuts, heard ? peakDb(wav) : null),
    freezes,
  };
}

export function judge(
  take: string,
  seconds: number,
  fps: number | null,
  freezes: readonly { ms: number }[],
  soundGaps: number,
  soundLevel: number | null,
): Health {
  const frozen = freezes.reduce((a, f) => a + f.ms, 0) / 1000;
  const share = seconds > 0 ? frozen / seconds : 1;
  const silent = soundLevel === null || soundLevel < -60;
  const verdict =
    seconds < 1 || share > 0.03 || (fps ?? 30) < 20 || soundGaps > seconds / 10
      ? 'poor'
      : fps === null || share > 0.005 || silent || soundGaps > 0
        ? 'fair'
        : 'good';
  const picture =
    fps === null
      ? 'Too little moved in the picture to tell whether it freezes'
      : frozen < 0.05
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
    fps: Math.round((fps ?? 0) * 10) / 10,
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
