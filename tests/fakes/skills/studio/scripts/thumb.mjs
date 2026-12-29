import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ffmpeg } from './ff.mjs';

// Only what the app asks of the real one: a picture from a spec, and its check beside it.
const [file] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(file, 'utf8'));
const at = (name) => resolve(dirname(file), name);
const size = { cover: '1080:1920', thumbnail: '1920:1080' }[spec.format];
if (!size) throw new Error('format must be one of cover, thumbnail');
if (!existsSync(at(spec.picture.file))) throw new Error('no picture');
const brand = process.env.MEDIA_PRODUCT;
if (brand !== 'remote-cockpit' && !existsSync(join(brand, 'brand.json')))
  throw new Error('media product unknown');
const out = at(spec.out);
const image = /\.(png|jpe?g)$/i.test(spec.picture.file);
const from = [
  ...(image ? [] : ['-ss', String(spec.picture.at ?? 0)]),
  ...['-i', at(spec.picture.file), '-frames:v', '1'],
];
ffmpeg([...from, '-vf', `scale=${size}`, '-update', '1', out]);
if (spec.format === 'thumbnail') ffmpeg(['-i', out, '-q:v', '2', out.replace('.png', '.jpg')]);
writeFileSync(out.replace('.png', '-check.png'), '');
if (process.env.FAKE_LOG)
  writeFileSync(process.env.FAKE_LOG, `${JSON.stringify(spec)}\n`, { flag: 'a' });
