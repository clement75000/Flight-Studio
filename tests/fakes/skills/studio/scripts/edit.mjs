import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENCODE, ffmpeg, opt } from './ff.mjs';

const session = resolve(process.argv[2]);
const edl = JSON.parse(readFileSync(resolve(process.argv[3]), 'utf8'));
for (const k of ['intro', 'outro'])
  if (!edl[k]?.seg || !edl[k]?.title)
    throw new Error(`edl.${k} missing: every cut has an intro and an outro`);
const clips = [edl.intro, ...edl.clips, edl.outro];
let phase;
for (const [i, c] of clips.entries()) {
  // The real one wants the preview segment too, though it reads the .game one.
  if (!existsSync(join(session, 'segments', `${c.seg}.mp4`)))
    throw new Error(`clip ${i}: no segments/${c.seg}.mp4 (compose)`);
  if (!(c.out > c.in)) throw new Error(`clip ${i} (${c.seg}): out must be after in`);
  phase = c.phase ?? phase;
  if ((c.speed ?? 1) > 1 && !/taxi/i.test(phase ?? ''))
    throw new Error(
      `clip ${i} (${c.seg} ${c.in}-${c.out}, ${phase ?? 'no phase'}): ×${c.speed} refused — the cut ` +
        'runs in real time except taxi. Cut the dead time out instead (split the clip).',
    );
  if (/refuse/i.test(c.title ?? ''))
    throw new Error(`clip ${c.seg} ${c.in}-${c.out}: this title is refused`);
}
for (const [i, c] of clips.entries())
  console.log(`clip ${i} ${c.seg} ${c.in}-${c.out}${c.title ? ` "${c.title}"` : ''}`);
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
  if (c.still && !existsSync(resolve(session, c.still.file)))
    throw new Error(`clip ${i}: no still ${resolve(session, c.still.file)}`);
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
  if (i === 0 || c.phase || i === clips.length - 1)
    chapters.push(
      `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${c.phase ?? c.title}`,
    );
  at += c.out - c.in;
}
writeFileSync(join(work, 'join.txt'), clips.map((_, i) => `file '${name(i)}'`).join('\n'));
ffmpeg(['-f', 'concat', '-i', join(work, 'join.txt'), '-c', 'copy', out]);
writeFileSync(out.replace(/\.mp4$/, '.chapters.txt'), chapters.join('\n'));
console.log(`final: ${at.toFixed(1)} s`);
