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
const session = resumed ? args[args.indexOf('--resume') + 1] : 's-1';
const schema = args.includes('--json-schema') ? args[args.indexOf('--json-schema') + 1] : '';
if (schema.includes('"$schema"')) {
  console.error('Error: --json-schema is not a valid JSON Schema: no schema with key or ref');
  process.exit(1);
}
const send = (e) => console.log(JSON.stringify({ ...e, session_id: session }));
const n = resumed ? 2 : 1; // a continued session reports the total of its requests so far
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
const tool = (name, input) =>
  send({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });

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
if (schema.includes('"beats"')) {
  // The first move offered for each phase, and one that can't be played where it is put.
  const first = (phase) => new RegExp(`^- (\\S+) \\([^)]*\\b${phase}\\b`, 'm').exec(text)?.[1];
  end({
    say: 'A quiet departure, and a coast that comes closer in every shot.',
    beats: [
      { phase: 'Gate', move: first('Gate'), why: 'It shows where the flight begins.' },
      { phase: 'Taxi', move: first('Taxi'), why: 'The aircraft leaves its stand.' },
      { phase: 'Gate', move: first('Cruise'), why: 'This one is in the wrong place.' },
      { phase: 'Cruise', move: first('Cruise'), why: 'The sea all around.' },
    ],
  });
} else if (schema.includes('"story"')) {
  const seg = /^- (\S+): (\d+) s/m.exec(text);
  const last = existsSync('studio/fake.json')
    ? JSON.parse(readFileSync('studio/fake.json', 'utf8'))
    : null;
  const take = seg?.[1] ?? last?.take;
  const len = Number(seg?.[2] ?? last?.len);
  writeFileSync('studio/fake.json', JSON.stringify({ take, len }));
  tool('Read', { file_path: 'studio/sheets/1.jpg' });
  const s = (a) => Math.round(a * len * 10) / 10;
  end({
    story:
      'A short hop with the sun behind the wing. It starts on a quiet stand and ends on the same coast.',
    // The first try breaks a rule on purpose, as a real one may.
    intro: {
      seg: take,
      in: s(0.5),
      out: s(0.62),
      title: resumed ? 'Lisbon – Madeira' : 'Refuse this',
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
} else if (schema.includes('"ops"')) {
  end({
    say: 'The taxi is shorter now, and the approach has a title that says what is at stake.',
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
  });
} else if (schema.includes('"findings"')) {
  end({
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
} else {
  tool('Bash', { command: 'node thumb.mjs', description: 'Making the thumbnails' });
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
  end(undefined, { result: 'Done' });
}
