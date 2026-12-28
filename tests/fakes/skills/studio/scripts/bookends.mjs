import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { duration, ENCODE, ffmpeg } from './ff.mjs';

const [project, file] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'))
  .map((p) => resolve(p));
const { opener, outro, join: J = 0.5 } = JSON.parse(readFileSync(file, 'utf8'));
const t = opener?.title;
if (opener && !(t?.lines?.length === 2 && t.from && t.to && opener.shots?.length))
  throw new Error('opener: needs "shots" and a "title" with two "lines", "from" and "to"');
if (outro && !(outro.shots?.length && outro.tagline?.length && outro.cta))
  throw new Error('outro: needs "shots", "tagline" and "cta"');
// The real one takes a product by its name, or a folder with a brand of its own.
const brand = process.env.MEDIA_PRODUCT;
if (brand !== 'remote-cockpit') {
  const { logo } = JSON.parse(readFileSync(join(brand, 'brand.json'), 'utf8'));
  readFileSync(join(brand, logo));
}
const seg = (s) => join(project, 'segments', `${s.seg}.mp4`);
for (const [name, o] of [
  ['opener', opener],
  ['outro', outro],
])
  for (const s of o?.shots ?? []) {
    if (!existsSync(seg(s))) throw new Error(`no segments/${s.seg}.mp4`);
    if (!(s.out - s.in > 2 * J))
      throw new Error(`shot ${s.seg} ${s.in}-${s.out}: too short for its dissolves`);
    const lags = process.env.FAKE_LAG === '1' && name === 'opener' && s === o.shots[0];
    console.log(
      `${name} ${s.seg} ${s.in}-${s.out}: 0 % repeated frames, longest hold ${lags ? '4: WARNING, looks laggy' : '1'}`,
    );
  }
const work = join(project, 'package', 'bookends');
mkdirSync(work, { recursive: true });
const page = (colour, out) =>
  ffmpeg(['-f', 'lavfi', '-i', `color=${colour}:s=320x180`, '-frames:v', '1', join(work, out)]);
if (process.argv.includes('--still')) {
  if (process.env.FAKE_NO_EDGE === '1') throw new Error('Edge did not start');
  if (opener) page('navy', 'title-end.png');
  if (outro) page('green', 'outro.png');
  process.exit();
}
// A busy PC: the first run gives up on the map and leaves a piece of it, as the real one does.
const busy = join(work, 'busy');
if (process.env.FAKE_BUSY === 'always' || (process.env.FAKE_BUSY === 'once' && !existsSync(busy))) {
  writeFileSync(busy, '');
  writeFileSync(join(work, 'title.mov.part1.mov'), 'piece');
  throw new Error('frames still bad after 3 re-takes: 4');
}
const make = (name, o, seconds) => {
  const out = join(project, 'segments', `${name}.mp4`);
  if (existsSync(out)) throw new Error(`${out} would be written over`);
  ffmpeg([
    ...['-stream_loop', '-1', '-ss', String(o.shots[0].in), '-i', seg(o.shots[0])],
    ...['-t', seconds.toFixed(3), ...ENCODE, out],
  ]);
  copyFileSync(out, join(project, 'segments', `${name}.game.mp4`));
  console.log(`segments/${name}.mp4: ${duration(out).toFixed(2)} s`);
};
const total = (o) => o.shots.reduce((n, s) => n + s.out - s.in, 0) - J * (o.shots.length - 1);
if (opener) {
  writeFileSync(join(work, 'title.mov'), 'moving');
  make('opener', opener, total(opener) - J + (t.dur ?? 8.3));
}
if (outro) make('outro', outro, total(outro));
