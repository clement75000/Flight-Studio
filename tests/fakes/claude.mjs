// Stands in for Claude Code: the same stream, no account. What it answers depends on what it is asked for.
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('2.1.358 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'auth' && args[1] === 'status') {
  const loggedIn = process.env.FAKE_SIGNED_OUT !== '1';
  console.log(JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none' }, null, 2));
  process.exit(loggedIn ? 0 : 1);
}
const text = readFileSync(0, 'utf8');
if (process.env.FAKE_LOG)
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ args, text, cwd: process.cwd() })}\n`);
const resumed = args.includes('--resume');
// Claude Code keeps a session under the folder it was made in, and finds it only from there.
const kept = join(
  process.env.FS_DATA ?? tmpdir(),
  'claude-sessions',
  process
    .cwd()
    .replace(/[^A-Za-z0-9]/g, '-')
    .slice(-150),
);
const session = resumed ? args[args.indexOf('--resume') + 1] : randomUUID();
if (resumed && !existsSync(join(kept, session))) {
  console.error(`No conversation found with session ID: ${session}`);
  process.exit(1);
}
const before = resumed ? Number(readFileSync(join(kept, session), 'utf8')) : 0;
mkdirSync(kept, { recursive: true });
writeFileSync(join(kept, session), String(before + 1));
const schema = args.includes('--json-schema') ? args[args.indexOf('--json-schema') + 1] : '';
if (schema.includes('"$schema"')) {
  console.error('Error: --json-schema is not a valid JSON Schema: no schema with key or ref');
  process.exit(1);
}
const send = (e) => console.log(JSON.stringify({ ...e, session_id: session }));
const n = before + 1; // a continued session reports the total of its requests so far
const modelUsage = {
  'claude-test': {
    inputTokens: 10 * n,
    outputTokens: 100 * n,
    cacheReadInputTokens: 1000 * n,
    cacheCreationInputTokens: 50 * n,
    costUSD: 0.25 * n,
  },
};
const end = (structured_output, more = {}) =>
  send({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: '',
    structured_output,
    modelUsage,
    ...more,
  });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** With --include-partial-messages a block arrives in pieces first, and whole after them. */
const block = async (content, field, pieces, ms) => {
  const event = (e) =>
    args.includes('--include-partial-messages') &&
    send({ type: 'stream_event', parent_tool_use_id: null, event: { index: 0, ...e } });
  const empty = content.type === 'text' ? { text: '' } : { input: {} };
  event({ type: 'content_block_start', content_block: { ...content, ...empty } });
  for (const p of pieces) {
    event({ type: 'content_block_delta', delta: { type: `${field}_delta`, [DELTA[field]]: p } });
    if (ms) await wait(ms);
  }
  event({ type: 'content_block_stop' });
  send({ type: 'assistant', parent_tool_use_id: null, message: { content: [content] } });
};
const DELTA = { text: 'text', input_json: 'partial_json' };
const cutUp = (t) => t.match(/[^]{1,24}/g) ?? [];
const tool = (name, input) =>
  block({ type: 'tool_use', name, input }, 'input_json', cutUp(JSON.stringify(input)));
const speak = (t, ms = 0) => block({ type: 'text', text: t }, 'text', cutUp(t), ms);
/** An answer in a fixed form is a tool call of its own, then the result. */
const answer = async (o) => {
  await tool('StructuredOutput', o);
  end(o);
};

send({ type: 'system', subtype: 'init' });
// As Claude Code 2.1 tells it for an account with a plan: fractions, and seconds since 1970.
const soon = Math.floor(Date.now() / 1000) + 7200;
send({
  type: 'rate_limit_event',
  uuid: 'r-1',
  rate_limit_info: {
    status: 'allowed',
    rateLimitType: 'five_hour',
    resetsAt: soon,
    utilization: 0.42,
    overageStatus: 'rejected',
    overageDisabledReason: 'org_level_disabled',
    isUsingOverage: false,
    unifiedWindows: {
      five_hour: { status: 'allowed', utilization: 0.42, resetsAt: soon },
      seven_day: {
        status: 'allowed_warning',
        utilization: 0.81,
        resetsAt: soon + 3 * 86400,
        surpassedThreshold: 0.75,
      },
    },
  },
});
// What the pilot wrote in a conversation, new or continued.
const said = /^(?:The pilot answers|THE PILOT SAYS): (".*")$/m.exec(text)?.[1];
const words = said && !schema.includes('"beats"') ? JSON.parse(said) : null;
if (schema.includes('"beats"')) {
  // The first move offered for each phase, and one that can't be played where it is put.
  const first = (phase) => new RegExp(`^- (\\S+) \\([^)]*\\b${phase}\\b`, 'm').exec(text)?.[1];
  const cruise = { phase: 'Cruise', move: first('Cruise'), why: 'The sea all around.' };
  await answer({
    plans: [
      {
        title: 'The coast comes closer',
        say: 'A quiet departure, and a coast that comes closer in every shot.',
        beats: [
          { phase: 'Gate', move: first('Gate'), why: 'It shows where the flight begins.' },
          { phase: 'Taxi', move: first('Taxi'), why: 'The aircraft leaves its stand.' },
          { phase: 'Gate', move: first('Cruise'), why: 'This one is in the wrong place.' },
          cruise,
        ],
      },
      { title: 'Alone over the sea', say: 'Long, wide and silent.', beats: [cruise] },
      {
        title: 'A working day',
        say: 'Close to the machine, from its stand to the runway.',
        beats: [{ phase: 'Taxi', move: first('Taxi'), why: 'Wheels, and work to do.' }],
      },
    ],
  });
} else if (schema.includes('"ideas"')) {
  if (args.includes('Read')) await tool('Read', { file_path: 'studio/sheets/1.jpg' });
  const three = /There is a cut\./.test(text)
    ? ['Open on the landing', 'A shorter taxi', 'Let the climb breathe']
    : /will post it on YouTube/.test(text)
      ? ['Will it land?', 'Madeira without words', 'Every second is real']
      : ['One chance to land', 'The quiet island', 'From gate to gate'];
  const again = text.includes('wants others');
  await answer({
    ideas: three.map((title) => ({
      title: again ? `${title}, another way` : title,
      pitch: 'It opens on the approach and takes about three minutes.',
    })),
  });
} else if (schema.includes('"story"')) {
  const seg = /^- (\S+): (\d+) s/m.exec(text);
  const last = existsSync('studio/fake.json')
    ? JSON.parse(readFileSync('studio/fake.json', 'utf8'))
    : null;
  const take = seg?.[1] ?? last?.take;
  const len = Number(seg?.[2] ?? last?.len);
  writeFileSync('studio/fake.json', JSON.stringify({ take, len }));
  await tool('Read', { file_path: 'studio/sheets/1.jpg' });
  const s = (a) => Math.round(a * len * 10) / 10;
  await answer({
    story:
      'A short hop with the sun behind the wing. It starts on a quiet stand and ends on the same coast.',
    // The first try breaks a rule on purpose, as a real one may.
    intro: {
      seg: take,
      in: s(0.5),
      out: s(0.62),
      title: before ? 'Lisbon – Madeira' : 'Refuse this',
    },
    clips: [
      {
        seg: take,
        in: s(0.02),
        out: s(0.2),
        phase: 'Taxi',
        title: 'Leaving the stand',
        why: 'It sets the place and the aircraft.',
      },
      {
        seg: take,
        in: s(0.22),
        out: s(0.45),
        phase: 'Takeoff',
        title: 'Rotation',
        why: 'The first big moment of the flight.',
      },
      {
        seg: take,
        in: s(0.6),
        out: s(0.8),
        phase: 'Approach',
        title: 'Over the water',
        why: 'The coast shows how low the approach is.',
      },
    ],
    outro: { seg: take, in: s(0.82), out: s(0.98), title: 'Welcome to Madeira' },
  });
} else if (schema.includes('"ways"') && words !== null && !/shorter|title|change/i.test(words)) {
  await answer({
    say: 'It opens on the approach because that is the **question** of the film: will it land?',
    ways: [],
  });
} else if (schema.includes('"ways"')) {
  await answer({
    say: 'The taxi can be shorter in two ways.',
    ways: [
      {
        title: 'A light touch',
        gives: 'The taxi stays, and the approach says what is at stake.',
        ops: [
          {
            op: 'change',
            clip: 'c1',
            set: { out: 3 },
            why: 'The taxi says all it has to say in fewer seconds.',
          },
          {
            op: 'change',
            clip: 'c3',
            set: { title: 'One chance to land' },
            why: 'The viewer learns why this approach matters.',
          },
        ],
      },
      {
        title: 'Straight to the runway',
        gives: 'The film starts faster, and loses its quiet beginning.',
        ops: [{ op: 'remove', clip: 'c1', why: 'The takeoff is the first thing that happens.' }],
      },
    ],
  });
} else if (schema.includes('"findings"')) {
  await answer({
    verdict: 'A clear little story. The middle needs one more view from outside.',
    findings: [
      {
        clip: 'c2',
        level: 'worth fixing',
        problem: 'The climb is seen from one angle only.',
        fix: 'Add an exterior shot in the climb.',
      },
    ],
  });
} else if (words !== null) {
  // "slowly" gives a test the time to stop it, hide it or watch it.
  if (args.includes('Read')) await tool('Read', { file_path: 'studio/sheets/1.jpg' });
  const reply = `## What the flight shows

You asked: *${words.slice(0, 80)}*

1. The **taxi** is long, but the light is good
2. The approach is the best part

| Part | Seconds |
| --- | ---: |
| Taxi | 3 |
| Approach | 4 |

\`\`\`
c1 → c3
\`\`\`

See [the approach chart](https://example.com/madeira) and <b>no page of its own</b>.`;
  await speak(reply, /slowly/i.test(words) ? 250 : 0);
  end(undefined, { result: reply });
} else {
  await speak('I read the edit first, then make the thumbnails.');
  await tool('Bash', { command: 'node thumb.mjs', description: 'Making the thumbnails' });
  mkdirSync('publish/videos', { recursive: true });
  mkdirSync('publish/miniatures', { recursive: true });
  copyFileSync('final.mp4', 'publish/videos/lisbon-madeira.mp4');
  for (let i = 1; i <= 5; i++)
    execFileSync(process.env.FFMPEG, [
      '-v',
      'error',
      '-y',
      '-ss',
      String(i),
      '-i',
      'final.mp4',
      '-frames:v',
      '1',
      '-update',
      '1',
      `publish/miniatures/0${i}.jpg`,
    ]);
  writeFileSync('publish/README.md', '# Publish kit\n\nOne long film.\n');
  writeFileSync(
    'publish/youtube-lisbon-madeira.md',
    `# YouTube: Lisbon to Madeira\n\nVideo: videos/lisbon-madeira.mp4\n\n## Titles\n\n1. Lisbon to Madeira in one quiet evening\n2. The approach pilots talk about\n\n## Description\n\n---\nFrom Lisbon to Madeira, in real time.\n\nLivery by [LIVERY AUTHOR]\n\n0:00 Lisbon – Madeira\n---\n\n## Tags\n\n\`\`\`\nmsfs, madeira approach, flight simulator\n\`\`\`\n`,
  );
  await speak('The kit is in **publish/**: five thumbnails and the texts.');
  end(undefined, { result: 'The kit is in **publish/**: five thumbnails and the texts.' });
}
