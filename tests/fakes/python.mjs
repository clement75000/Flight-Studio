// Stands in for Python running the music skill's scripts: the same arguments, files and messages, made with ffmpeg.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const all = process.argv.slice(2);
const at = all.findIndex((a) => a.endsWith('.py'));
// Alone and in UTF-8, or a title with an accent ends the real one on Windows.
if (at < 0 || !all.slice(0, at).includes('-I') || !all.slice(0, at).includes('utf8'))
  throw new Error('run it as: python -I -X utf8 <script>');
const script = basename(all[at]);
const [cmd, ...rest] = all.slice(at + 1);
const opt = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : undefined);
if (process.env.FAKE_LOG)
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ script, cmd, rest })}\n`);
const quit = (words) => {
  console.error(words);
  process.exit(1);
};
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const save = (f, o) => writeFileSync(f, JSON.stringify(o, null, 1));
const ffmpeg = (args) => execFileSync(process.env.FFMPEG, ['-v', 'error', '-y', ...args]);
const tone = (file, seconds, hz) =>
  ffmpeg([
    ...['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${seconds}`],
    ...['-af', 'volume=0.2', '-ar', '48000', '-ac', '2', file],
  ]);

const commands = {
  'score.py sample': () => {
    const seed = Number(opt('--seed') ?? 1);
    for (const [i, style] of opt('--styles').split(',').entries()) {
      const dir = join(opt('--out'), `${style}-s${seed}`);
      mkdirSync(dir, { recursive: true });
      tone(join(dir, 'sample.wav'), 4, 262 + 60 * i + 20 * seed);
      save(join(dir, 'sample.json'), {
        ...{ key: 'D major', bpm: 85.2, meter: [4, 4], duration: 4, style, seed },
      });
      console.log(`${dir}  ${style}, D major, 85.2 bpm, 4.0 s`);
    }
  },
  'score.py approve': () => {
    const dir = resolve(rest[0]);
    if (!existsSync(join(dir, 'sample.json')))
      quit(`${dir} is not a sample folder (no sample.json / sample.wav)`);
    save(join(dirname(dir), 'approved.json'), {
      sample: join(dir, 'sample.wav'),
      ...json(join(dir, 'sample.json')),
    });
  },
  'score.py compose': () => {
    const approved = opt('--approved');
    if (!approved || !existsSync(approved)) quit(`approval ${approved} not found`);
    const spec = json(rest[0]);
    if (spec.sections[0]?.at !== 0) quit('the first section starts at 0');
    mkdirSync(opt('--out'), { recursive: true });
    tone(join(opt('--out'), 'music.wav'), spec.duration, 330);
    save(join(opt('--out'), 'music.json'), { duration: spec.duration, sections: spec.sections });
  },
  'library.py search': () => {
    if (/nothing/i.test(rest[0]))
      quit('nothing usable: try other words (an instrument, a mood, a genre), in English');
    for (const [i, t] of [
      { title: 'Été en montagne', creator: 'Ana Lima', licence: 'by' },
      { title: 'Slow river', creator: 'Tom Hale', licence: 'cc0' },
    ].entries()) {
      const dir = join(opt('--out'), `${i + 1}-track`);
      mkdirSync(dir, { recursive: true });
      tone(join(dir, 'track.mp3'), 8, 392 + 50 * i);
      tone(join(dir, 'sample.wav'), 4, 392 + 50 * i);
      const landing = `https://example.com/${i + 1}`;
      const credit = `"${t.title}" by ${t.creator} is licensed under CC BY 4.0. ${landing}`;
      save(join(dir, 'meta.json'), { id: String(i + 1), ...t, landing, credit, duration: 8 });
    }
  },
  'library.py analyse': () => {
    if (!existsSync(rest[0])) quit(`no file ${rest[0]}`);
    console.log('100.0 bpm, 60.0 s, 25 bars, -14.0 LUFS');
    console.log(
      `  bars: ${Array.from({ length: 25 }, (_, n) => `${n}: ${(n * 2.4).toFixed(2)}`).join(', ')}`,
    );
  },
  'library.py approve': () => {
    if (!existsSync(join(rest[0], 'meta.json')))
      quit(
        `${rest[0]} is not a track folder from \`library.py search\` (no meta.json / sample.wav)`,
      );
    save(join(rest[0], 'approved.json'), { sample: join(rest[0], 'sample.wav') });
  },
  'library.py fit': () => {
    const meta = join(rest[0], 'meta.json');
    const found = existsSync(meta) ? json(meta) : null;
    if (found && !existsSync(join(rest[0], 'approved.json')))
      quit(
        'the user has not picked this track: let them listen to its sample.wav, then approve it',
      );
    if (!found && !opt('--licence'))
      quit("--licence standard | cc-by | cc0 | own: the track's licence, as its source shows it");
    const out = opt('--out');
    mkdirSync(out, { recursive: true });
    tone(join(out, 'music.wav'), Number(opt('--duration')), 440);
    const credit = found ? found.licence === 'by' && found.credit : opt('--credit');
    // A track with "short" in its name has nothing that can be repeated: the real one adds silence.
    const file = found ? join(rest[0], 'track.mp3') : resolve(rest[0]);
    const edits = /short/i.test(basename(file))
      ? [{ note: 'too short and no repeatable stretch: padded with silence' }]
      : [{ repeat: [1, 5], times: 2, rhythmMatch: 0.9 }];
    if (credit) writeFileSync(join(out, 'credit.txt'), `${credit}\n`);
    save(join(out, 'music.json'), {
      ...{ file, duration: Number(opt('--duration')), credit: credit || null, edits },
    });
  },
  'aerial.py mix': () => {
    const [video, music] = rest;
    const cues = opt('--sfx') ? json(opt('--sfx')) : [];
    const lines = cues.map((c, i) => {
      if (!['accent', 'ambience'].includes(c.role)) quit(`role ${c.role}`);
      if (!existsSync(c.file)) quit(`no file ${c.file}`);
      if (!(c.at >= 0) || (c.role === 'ambience' && !c.for))
        quit(`effect ${c.id}: nothing to play at ${c.at} s`);
      return `[${i + 2}:a]atrim=start=${c.from},adelay=${Math.round(c.at * 1000)}:all=1[e${i}];`;
    });
    const names = cues.map((_, i) => `[e${i}]`).join('');
    ffmpeg([
      ...['-i', video, '-i', music, ...cues.flatMap((c) => ['-i', c.file]), '-filter_complex'],
      `${lines.join('')}[0:a][1:a]${names}amix=inputs=${cues.length + 2}:duration=first[a]`,
      ...['-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', opt('--out')],
    ]);
  },
  'narrate.py tts': () => {
    const { lines, voice } = json(rest[0]);
    if (!voice) quit('no voice');
    if (lines.some((l) => l.text.includes('unreachable')))
      quit(
        'Traceback (most recent call last):\n  File "connector.py", line 1598, in _create_direct_connection\naiohttp.client_exceptions.ClientConnectorDNSError: Cannot connect to host speech.platform.bing.com:443 ssl:<ssl.SSLContext object at 0x1> [getaddrinfo failed]',
      );
    const out = opt('--out');
    mkdirSync(out, { recursive: true });
    const cues = lines.map(({ id, text }) => {
      const file = join(resolve(out), `${id}.mp3`);
      tone(file, 0.8, 520);
      return { id, at: 0, end: 0.8, dur: 0.8, file, text };
    });
    save(join(out, 'cues.json'), cues);
    writeFileSync(join(out, 'narration.srt'), '');
  },
  'narrate.py mix': () => {
    const cues = json(rest[1]);
    const delayed = cues.map((c, i) => {
      if (!existsSync(c.file)) quit(`no file ${c.file}`);
      return `[${i + 1}:a]adelay=${Math.round(c.at * 1000)}:all=1[v${i}]`;
    });
    const names = cues.map((_, i) => `[v${i}]`).join('');
    ffmpeg([
      ...['-i', rest[0], ...cues.flatMap((c) => ['-i', c.file])],
      '-filter_complex',
      `${delayed.join(';')};[0:a]${names}amix=inputs=${cues.length + 1}:duration=first[a]`,
      ...['-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', opt('--out')],
    ]);
  },
};
const run = commands[`${script} ${cmd}`];
if (!run) quit(`${script} ${cmd}: not one of its commands`);
run();
