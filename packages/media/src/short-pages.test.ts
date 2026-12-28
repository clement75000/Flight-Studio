import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { brandShort, duration, endPage, findFfmpeg, markPage, probeOf, readBrand } from './index';

const tmp = mkdtempSync(join(tmpdir(), 'fs-pages-'));
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});
writeFileSync(
  join(tmp, 'brand.json'),
  JSON.stringify({ name: 'X', logo: 'logo.svg', accent: '0xFFC21A', frame: '0xE2E7EB' }),
);
const end = {
  ...{ name: 'Remote Cockpit', tagline: ['For <you>'], button: 'Free' },
  ...{ under: 'Full flight', small: '' },
};

it('writes words as words, in the colours of the brand', () => {
  const brand = readBrand(tmp);
  expect(endPage(brand, end)).toContain('For &lt;you>');
  expect(endPage(brand, end)).toContain('REMOTE <span style="color:#FFC21A">COCKPIT</span>');
  expect(markPage(brand, 'Remote Cockpit')).toContain('logo.svg');
});

it('ends with the Short, with the logo and without', async () => {
  const ffmpeg = findFfmpeg() ?? 'ffmpeg';
  const picture = join(tmp, 'short-render.mp4');
  const skills = resolve(import.meta.dirname, '../../../tests/fakes/skills');
  const tools = { ffmpeg, ffprobe: probeOf(ffmpeg), skills, encoder: 'libx264' };
  // The pages are pictures that go on for ever: only the Short says when it is over.
  const step = { say: () => {}, signal: AbortSignal.timeout(20_000) };
  for (const mark of ['Remote Cockpit', '']) {
    execFileSync(ffmpeg, [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30:duration=3'],
      ...['-f', 'lavfi', '-i', 'sine=duration=3', '-c:v', 'libx264', '-preset', 'ultrafast'],
      picture,
    ]);
    await brandShort(tools, picture, readBrand(tmp), { mark, end, endsAt: 2 }, step);
    expect(await duration(tools, picture)).toBeCloseTo(3, 0);
  }
  expect(readdirSync(tmp)).not.toContain('short-branded.mp4');
}, 45_000);
