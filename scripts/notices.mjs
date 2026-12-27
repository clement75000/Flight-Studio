// The packages inside the built app. `node scripts/notices.mjs` rewrites THIRD-PARTY-NOTICES.md, `--check` only compares.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ALLOWED =
  /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|0BSD|Apache-2\.0|LGPL-3\.0(-or-later|-only)?|LGPLv3|OFL-1\.1|BlueOak-1\.0\.0|Unlicense|CC0-1\.0)$/;
export function packages() {
  const byLicence = JSON.parse(
    execSync('pnpm -r licenses list --prod --json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  return Object.entries(byLicence)
    .flatMap(([licence, list]) => list.map((p) => ({ ...p, licence })))
    .filter((p) => !p.name.startsWith('@flight-studio'))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = packages();
  const bad = all.filter((p) => !ALLOWED.test(p.licence));
  if (bad.length)
    throw new Error(
      `Check that these licences allow use in an app that is not open source: ${bad.map((p) => `${p.name} (${p.licence})`).join(', ')}`,
    );
  const text = `# Third-party notices

The built app contains these packages, unchanged; the release holds each one's licence text in \`licenses/\`. It also holds
the official Node.js program (MIT, https://nodejs.org), unchanged. \`node-simconnect\` is under the LGPL: this repository
has everything needed to rebuild the app with a changed copy of it, and \`LICENSE\` allows that. The LGPL adds to the GPL,
whose text is in \`docs/licences/GPL-3.0.txt\`, and in \`licenses/\` in the release.

| Package | Version | Licence |
| --- | --- | --- |
${all.map((p) => `| ${p.name} | ${p.versions.join(', ')} | ${p.licence} |`).join('\n')}
`;
  if (process.argv.includes('--check')) {
    const names = (s) =>
      s
        .split('\n')
        .filter((l) => /^\| [@a-z]/.test(l))
        .map((l) => l.split('|')[1].trim())
        .join();
    if (names(readFileSync('THIRD-PARTY-NOTICES.md', 'utf8')) !== names(text))
      throw new Error('THIRD-PARTY-NOTICES.md is out of date: run node scripts/notices.mjs');
  } else writeFileSync('THIRD-PARTY-NOTICES.md', text);
  console.log(`${all.length} packages, all with a compatible licence`);
}
