// Films the game and the app until STOP, like `run-step.mjs steps/90-watch.mjs --record`.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const opt = (n) => process.argv[process.argv.indexOf(n) + 1];
const [session, name] = [opt('--session'), opt('--name')];
const dir = join(session, 'video', name);
mkdirSync(dir, { recursive: true });
// The real one clears a STOP left over from before, once it has loaded.
await new Promise((r) => setTimeout(r, 800));
rmSync(join(session, 'STOP'), { force: true });
const startMs = Date.now();
const film = (input, out) =>
  spawn(
    process.env.FFMPEG,
    [
      '-v',
      'error',
      '-y',
      '-re',
      '-f',
      'lavfi',
      '-i',
      input,
      ...(out.endsWith('.mkv')
        ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']
        : ['-ac', '2']),
      join(dir, out),
    ],
    { stdio: ['pipe', 'ignore', 'ignore'] },
  );
const all = [
  film('testsrc2=size=640x360:rate=30', 'game.mkv'),
  film('testsrc=size=320x240:rate=30', 'app.mkv'),
  film('sine=frequency=180:sample_rate=48000', 'game.wav'),
];
while (!existsSync(join(session, 'STOP'))) await new Promise((r) => setTimeout(r, 200));
await Promise.all(
  all.map(
    (p) =>
      new Promise((r) => {
        p.once('exit', r);
        p.stdin.write('q');
      }),
  ),
);
appendFileSync(
  join(session, 'marks.jsonl'),
  `${JSON.stringify({ step: name, startMs, endMs: Date.now(), gameStartMs: startMs, audioStartMs: startMs, appStartMs: startMs })}\n`,
);
