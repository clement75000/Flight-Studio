import { expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaFrom, captureArgs, judge, peakDb, progressOf, run, thumbEvery } from './index';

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
