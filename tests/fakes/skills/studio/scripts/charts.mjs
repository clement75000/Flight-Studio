// Downloads nothing: a link whose name says "gone" fails as a real one may.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ffmpeg } from './ff.mjs';

const chart = (out, n) =>
  ffmpeg([
    ...['-f', 'lavfi', '-i', `testsrc2=size=600x800,drawbox=x=${20 * n}:w=40:color=black:t=fill`],
    ...['-frames:v', '1', '-update', '1', '-f', 'image2', '-c:v', 'png', out],
  ]);
const [what, a, b, flag, page = '1'] = process.argv.slice(2);
if (what === 'fetch') {
  const list = JSON.parse(readFileSync(b === '-' ? 0 : b, 'utf8'));
  for (const d of ['charts', 'plain']) mkdirSync(join(a, 'assets', d), { recursive: true });
  const out = list.map(({ name: asked, url }, i) => {
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(asked)) throw new Error(`a name like ${asked}`);
    if (!url.startsWith('https://')) return { name: asked, ok: false, error: 'only https links' };
    if (url.includes('gone')) return { name: asked, ok: false, error: 'the site answered 404' };
    let name = asked;
    for (let n = 2; existsSync(join(a, 'assets', 'plain', `${name}.png`)); n++)
      name = `${asked}-${n}`;
    const [file, picture] = [`assets/charts/${name}.pdf`, `assets/plain/${name}.png`];
    writeFileSync(join(a, file), '%PDF-1.4 a chart');
    chart(join(a, picture), i);
    return { name, ok: true, file, picture, pages: 2, page: 1 };
  });
  console.log(JSON.stringify(out));
  if (out.length && out.every((c) => !c.ok)) process.exitCode = 1;
} else if (what === 'picture' && flag === '--page') {
  const data = readFileSync(a);
  if (data.includes('broken')) {
    console.error('the PDF could not be read');
    process.exit(1);
  }
  chart(b, Number(page));
  console.log(
    JSON.stringify({ picture: b, pages: data.toString('latin1').startsWith('%PDF') ? 2 : 1 }),
  );
} else throw new Error(`charts.mjs ${process.argv.slice(2).join(' ')}`);
