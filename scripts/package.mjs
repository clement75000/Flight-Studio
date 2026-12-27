// Makes two zips in release/ with the same files: the built app, the official node.exe, and a shortcut to start it.
//   flight-studio-<version>-win-x64.zip   one folder, to unpack by hand
//   flight-studio-<version>-hangar.zip    no folder around it, and hangar.json: what Hangar installs
// `--name dev` stands for the version in the files' names.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { packages } from './notices.mjs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const NODE = `v${readFileSync('.nvmrc', 'utf8').trim().replace(/^v/, '')}`;
const { values } = parseArgs({ options: { name: { type: 'string', default: version } } });
const name = `flight-studio-${values.name}-win-x64`;
const dir = join('release', name);
rmSync('release', { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });

const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
// `24` in .nvmrc means its newest release.
const base = `https://nodejs.org/dist/${/^v\d+$/.test(NODE) ? `latest-${NODE}.x` : NODE}`;
const sums = (await get(`${base}/SHASUMS256.txt`)).toString();
const node = await get(`${base}/win-x64/node.exe`);
if (!sums.includes(`${sha(node)}  win-x64/node.exe`))
  throw new Error('node.exe does not match its published checksum');
writeFileSync(join(dir, 'node.exe'), node);

cpSync('dist', join(dir, 'dist'), { recursive: true });
for (const f of ['LICENSE', 'README.md', 'THIRD-PARTY-NOTICES.md']) cpSync(f, join(dir, f));
mkdirSync(join(dir, 'licenses'));
// The LGPL of node-simconnect asks for the GPL's text beside its own.
cpSync('docs/licences/GPL-3.0.txt', join(dir, 'licenses', 'GPL-3.0.txt'));
for (const p of packages())
  for (const f of readdirSync(p.paths[0]).filter((n) => /^(licen[cs]e|copying|notice)/i.test(n)))
    cpSync(join(p.paths[0], f), join(dir, 'licenses', `${p.name.replace('/', '__')}-${f}`), {
      recursive: true,
    });
writeFileSync(
  join(dir, 'package.json'),
  JSON.stringify(
    { name: 'flight-studio', version, license: 'UNLICENSED', type: 'module' },
    null,
    2,
  ),
);
writeFileSync(
  join(dir, 'Flight-Studio.cmd'),
  [
    '@echo off',
    'title Flight-Studio',
    'cd /d "%~dp0"',
    'echo Keep this window open while you use Flight-Studio. A running recording survives closing it.',
    '"%~dp0node.exe" dist\\server.js --open',
    'if errorlevel 1 pause',
    '',
  ].join('\r\n'),
);
// Windows' own tar: Git's can't write zip files.
const pack = (file, cwd, entries) => {
  execFileSync(
    join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'),
    ['-a', '-c', '-f', resolve('release', file), ...entries],
    { cwd },
  );
  const zip = readFileSync(join('release', file));
  writeFileSync(join('release', `${file}.sha256`), `${sha(zip)}  ${file}\n`);
  console.log(`release/${file}, ${(zip.length / 1e6).toFixed(0)} MB`);
};
pack(`${name}.zip`, 'release', [name]);
cpSync('hangar.json', join(dir, 'hangar.json'));
pack(`flight-studio-${values.name}-hangar.zip`, dir, readdirSync(dir));
