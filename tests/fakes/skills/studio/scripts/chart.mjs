import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ffmpeg, opt } from './ff.mjs';

const [first, second, third] = process.argv.slice(2);
if (first === 'grid') {
  const area = /^\d+:\d+:\d+:\d+$/.test(third ?? '') ? `crop=${third},` : '';
  if (!(Number(opt('--scale')) > 0)) throw new Error('a scale');
  ffmpeg([
    '-i',
    second,
    '-vf',
    `${area}drawgrid=w=50:h=50`,
    '-frames:v',
    '1',
    '-update',
    '1',
    opt('--out'),
  ]);
} else {
  const spec = JSON.parse(readFileSync(first, 'utf8'));
  const at = (f) => resolve(dirname(first), f);
  for (const k of ['route', 'runway'])
    if (spec[k] === undefined) throw new Error(`"${k}" is missing`);
  if (!spec.route && !spec.runway) throw new Error('nothing to draw');
  if (!existsSync(at(spec.image))) throw new Error(`no chart ${spec.image}`);
  const [w, h, x, y] = (spec.crop ?? '99999:99999:0:0').split(':').map(Number);
  for (const [px, py, name] of [...(spec.route || []), ...(spec.runway || [])])
    if (px < x || py < y || px > x + w || py > y + h)
      throw new Error(`${name} is outside the crop`);
  const dots = [...(spec.route || []), ...(spec.runway || [])]
    .map(([px, py]) => `drawbox=x=${px - 5}:y=${py - 5}:w=10:h=10:color=green:t=fill`)
    .join(',');
  ffmpeg(['-i', at(spec.image), '-vf', dots, '-frames:v', '1', '-update', '1', at(spec.out)]);
  writeFileSync(
    `${at(spec.out)}.json`,
    JSON.stringify({ route: !!spec.route, runway: !!spec.runway }),
  );
}
