import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENCODE, ffmpeg, opt } from './ff.mjs';

const session = resolve(process.argv[2]);
const edl = JSON.parse(readFileSync(resolve(process.argv[3]), 'utf8'));
for (const k of ['intro', 'outro'])
  if (!edl[k]?.seg || !edl[k]?.title)
    throw new Error(`edl.${k} missing: every cut has an intro and an outro`);
const clips = [edl.intro, ...edl.clips, edl.outro];
for (const c of clips) {
  if (!existsSync(join(session, 'segments', `${c.seg}.game.mp4`)))
    throw new Error(`no segment ${c.seg}`);
  if (/refuse/i.test(c.title ?? ''))
    throw new Error(`clip ${c.seg} ${c.in}-${c.out}: this title is refused`);
}
if (process.argv.includes('--plan')) {
  console.log(`${clips.length} clips`);
  process.exit();
}
const work = join(session, 'edit');
mkdirSync(work, { recursive: true });
const out = opt('--out');
const name = (i) => `clip-${String(i).padStart(2, '0')}.mp4`;
const chapters = [];
let at = 0;
for (const [i, c] of clips.entries()) {
  ffmpeg([
    '-ss',
    String(c.in),
    '-t',
    String(c.out - c.in),
    '-i',
    join(session, 'segments', `${c.seg}.game.mp4`),
    ...ENCODE,
    join(work, name(i)),
  ]);
  console.log(`encoded clip ${i}`);
  if (i === 0 || c.phase)
    chapters.push(
      `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${c.phase ?? c.title}`,
    );
  at += c.out - c.in;
}
writeFileSync(join(work, 'join.txt'), clips.map((_, i) => `file '${name(i)}'`).join('\n'));
ffmpeg(['-f', 'concat', '-i', join(work, 'join.txt'), '-c', 'copy', out]);
writeFileSync(out.replace(/\.mp4$/, '.chapters.txt'), chapters.join('\n'));
console.log(`final: ${at.toFixed(1)} s`);
