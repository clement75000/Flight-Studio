import { readFileSync } from 'node:fs';
import { ffmpeg, opt } from './ff.mjs';

// Only what the app asks of the real one: a still of a page.
const [page, out] = process.argv.slice(2);
if (process.env.FAKE_NO_EDGE === '1') throw new Error('Edge did not start');
if (!readFileSync(page, 'utf8').startsWith('<!doctype html>')) throw new Error('not a page');
if (opt('--size') !== '1080x1920' || !out.endsWith('.png')) throw new Error('not an upright still');
ffmpeg(['-f', 'lavfi', '-i', 'color=navy:s=180x320', '-frames:v', '1', out]);
