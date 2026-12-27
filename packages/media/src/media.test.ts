import { expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  areaFrom,
  captureArgs,
  heardGaps,
  judge,
  packetsOf,
  peakDb,
  progressOf,
  run,
  seenFreezes,
  thumbEvery,
} from './index';

it('records the whole monitor when the game fills it, else its window', () => {
  expect(areaFrom('1920 1080 0 0 1920 1080')).toBeNull();
  expect(areaFrom('1601 901 100 50 1920 1080')).toBe('1600:900:100:50');
  expect(areaFrom('1920 1080 -8 -8 1920 1080')).toBe('1912:1072:0:0');
  expect(areaFrom('')).toBeNull();
});
it('keeps frames on the graphics card with NVENC, and brings them down without it', () => {
  const o = {
    monitor: 1,
    encoder: 'h264_nvenc',
    method: 'ddagrab',
    mock: false,
    area: '100:50:4:6',
    out: 'x.mkv',
  };
  expect(captureArgs(o).join(' ')).toContain(
    'ddagrab=output_idx=1:framerate=30:draw_mouse=0:video_size=100x50:offset_x=4:offset_y=6 -c:v h264_nvenc',
  );
  expect(captureArgs({ ...o, encoder: 'libx264' }).join(' ')).toContain('hwdownload');
  expect(captureArgs({ ...o, method: 'gfxcapture' }).join(' ')).toContain('gfxcapture');
});
it('judges a take', () => {
  expect(judge('a', 100, 30, [], 0, -12)).toMatchObject({
    verdict: 'good',
    text: 'The picture never froze, and the sound is clean.',
  });
  expect(judge('a', 100, 30, [], 0, -90).verdict).toBe('fair');
  expect(judge('a', 100, 29, [{ ms: 1000 }], 0, -12).verdict).toBe('fair');
  expect(judge('a', 100, 12, [], 0, -12).verdict).toBe('poor');
  expect(judge('a', 100, 30, [], 2, null).text).toContain('no sound');
  expect(judge('a', 100, null, [], 0, -12)).toMatchObject({
    verdict: 'fair',
    text: 'Too little moved in the picture to tell whether it freezes, and the sound is clean.',
  });
});
it('counts a freeze only where the picture moved, stood still and jumped', () => {
  // 30 frames a second, a whole picture every 5 s. Sizes as filmed: moving 60,000 bytes, still 300.
  const film = (size: (t: number) => number) =>
    packetsOf(
      Array.from({ length: 600 }, (_, i) => {
        const key = i % 150 === 0;
        return `${(i / 30).toFixed(6)},${key ? 390_000 : size(i / 30)},${key ? 'K__' : '___'}`;
      }).join('\r\n'),
    );
  const hitch = { at: 3, ms: 1000 };
  const within = (t: number, f: { at: number; ms: number }) =>
    t > f.at + 0.001 && t < f.at + f.ms / 1000 - 0.001;
  const flying = seenFreezes(
    film((t) => (within(t, hitch) ? 100 : 60_000)),
    [hitch],
  );
  expect(flying.freezes).toEqual([hitch]);
  expect(flying.fps).toBeGreaterThan(27);
  // Ended by a whole picture, it still counts when the film goes on moving.
  const late = { at: 9, ms: 1000 };
  expect(
    seenFreezes(
      film((t) => (within(t, late) ? 100 : 60_000)),
      [late],
    ).freezes,
  ).toEqual([late]);
  // The cockpit at the gate from 5 s on: cut up by the whole pictures, and left with a view key at 18 s.
  const parked = seenFreezes(
    film((t) => (t < 5 || t >= 18 ? 60_000 : 300)),
    [
      { at: 5, ms: 5000 },
      { at: 10, ms: 5000 },
      { at: 15, ms: 3000 },
    ],
  );
  expect(parked.freezes).toEqual([]);
  expect(parked.fps).toBeGreaterThan(27);
  expect(
    seenFreezes(
      film(() => 300),
      [{ at: 0, ms: 5000 }],
    ),
  ).toEqual({ freezes: [], fps: null });
  expect(seenFreezes([], [])).toEqual({ freezes: [], fps: null });
});
it('counts a gap only where the sound is cut off, not where it fades', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'fs-')), 'a.wav');
  const rate = 48_000;
  const b = Buffer.alloc(44 + rate * 4);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24);
  const loud = (t: number) => {
    if (t >= 0.2 && t < 0.3) return 0; // cut off
    return t >= 0.5 && t < 0.8 ? 1000 * (Math.abs(t - 0.65) / 0.15) ** 6 : 1000; // fades, and comes back
  };
  for (let i = 0; i < rate; i++) {
    const v = Math.round(loud(i / rate) * Math.sin((i / rate) * 2 * Math.PI * 440));
    b.writeInt16LE(v, 44 + i * 4);
    b.writeInt16LE(v, 46 + i * 4);
  }
  writeFileSync(f, b);
  expect(
    heardGaps(f, [
      [0.2, 0.1],
      [0.6, 0.1],
    ]),
  ).toEqual([[0.2, 0.1]]);
});
it('measures the loudest sample', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'fs-')), 'a.wav');
  const b = Buffer.alloc(44 + 4000);
  b.writeInt16LE(16384, 1044);
  writeFileSync(f, b);
  expect(peakDb(f)).toBe(-6);
});
it('reads progress and spaces thumbnails', () => {
  expect(progressOf('out_time_us=5000000', 10)).toBe(0.5);
  expect(progressOf('frame=3', 10)).toBeNull();
  expect([thumbEvery(60), thumbEvery(6000)]).toEqual([1, 15]);
});
it('gives a failed program’s message without its stack', async () => {
  await expect(
    run(process.execPath, ['-e', 'throw new Error("best takes\\n  must stay")']),
  ).rejects.toThrow(/^best takes\n {2}must stay$/);
  const stop = new AbortController();
  setTimeout(() => {
    stop.abort();
  }, 100);
  await expect(
    run(process.execPath, ['-e', 'setTimeout(()=>{}, 9000)'], { signal: stop.signal }),
  ).rejects.toThrow('Stopped');
});

it('leaves nothing unread while filming: a full pipe would make ffmpeg deaf to Stop', () => {
  const args = captureArgs({
    monitor: 0,
    encoder: 'h264_nvenc',
    method: 'ddagrab',
    mock: false,
    area: null,
    out: 'x.mkv',
  });
  expect(args.join(' ')).not.toContain('pipe:');
});
