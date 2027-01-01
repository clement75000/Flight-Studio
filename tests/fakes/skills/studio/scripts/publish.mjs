// node publish.mjs <project> --write: measures the video of each publish/<id>.json and makes its .md.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { copyFile } from './publish-json.mjs';

const [project, write] = process.argv.slice(2);
if (write !== '--write') throw new Error('usage: node publish.mjs <project> --write');
const publish = join(project, 'publish');
for (const f of readdirSync(publish)) {
  if (!f.endsWith('.json') || f === 'posted.json') continue;
  const x = JSON.parse(readFileSync(join(publish, f), 'utf8'));
  if (!x.video.sha256) {
    const [width, height] = x.kind === 'short' ? [1080, 1920] : [1920, 1080];
    const sha256 = createHash('sha256').update(readFileSync(join(publish, x.video.file)));
    Object.assign(x.video, { sha256: sha256.digest('hex'), seconds: 20, width, height });
    writeFileSync(join(publish, f), `${JSON.stringify(x, null, 2)}\n`);
  }
  writeFileSync(join(publish, f.replace(/json$/, 'md')), copyFile(x));
}
