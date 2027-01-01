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
import { fileURLToPath } from 'node:url';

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
if (process.env.FAKE_OLD === '1' && args.includes('--effort')) {
  console.error("error: unknown option '--effort'");
  process.exit(1);
}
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
const tool = (name, input, ms = 0) =>
  block({ type: 'tool_use', name, input }, 'input_json', cutUp(JSON.stringify(input)), ms);
const speak = (t, ms = 0) => block({ type: 'text', text: t }, 'text', cutUp(t), ms);
/** Before a tool of these is used, the real one asks the server named for it. With nobody to ask, the answer is no. */
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const mustAsk = JSON.parse(option('--settings') ?? '{}').permissions?.ask ?? [];
const permitted = async (name, input) => {
  if (!mustAsk.includes(name)) return '';
  const who = option('--permission-prompt-tool');
  if (!who) return `Claude requested permissions to use ${name}, but you haven't granted it yet.`;
  const [, server, tool] = who.split('__');
  const { url, headers } = JSON.parse(option('--mcp-config')).mcpServers[server];
  const post = async (method, params, id = 1) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }),
    });
    return id === null ? null : r.json();
  };
  if ((await post('server/discover', {})).error?.code !== -32601) throw new Error('found what?');
  await post('initialize', { protocolVersion: '2025-11-25', capabilities: {} });
  await post('notifications/initialized', {}, null);
  const { tools } = (await post('tools/list', {})).result;
  if (!tools.some((t) => t.name === tool)) throw new Error(`no tool ${tool}`);
  const { result } = await post('tools/call', {
    name: tool,
    arguments: { tool_name: name, input, tool_use_id: 'toolu_1' },
    _meta: { progressToken: 6 },
  });
  const said = JSON.parse(result.content[0].text);
  return said.behavior === 'allow' ? '' : said.message;
};
/** Uses a tool when it may, and tells what came of it. */
const use = async (name, input) => {
  await tool(name, input);
  const no = await permitted(name, input);
  return no ? `${name} was not allowed: ${no}` : `${name} worked.`;
};
/** An answer in a fixed form is a tool call of its own, then the result. */
const answer = async (o, ms = 0) => {
  await tool('StructuredOutput', o, ms);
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
const said = /^(?:The pilot answers|THE PILOT SAYS|THE NOTE): (".*")$/m.exec(text)?.[1];
const words = said && !schema.includes('"beats"') ? JSON.parse(said) : null;
// "slowly" gives a test the time to stop it, hide it or watch it.
const reply = `## What the flight shows

You asked: *${(words ?? '').slice(0, 80)}*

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
const pace = /slowly/i.test(words ?? '') ? 250 : 0;
const reads = (args[args.indexOf('--tools') + 1] ?? '').split(',').includes('Read');
const only = (tools) => {
  const has = args.includes('--tools') ? args[args.indexOf('--tools') + 1] : 'everything';
  if (has !== tools) throw new Error(`this request may use ${has}, not ${tools}`);
};
/** Shots for an opening on a map, when the request says there is one, and for an end screen. */
const screens = (seg, len, good) => {
  const shot = (from) => ({ seg, in: from, out: Math.round((from + 1.5) * 10) / 10 });
  const map =
    !/^"opening": an empty list/m.test(text) && (!before || existsSync('studio/fake-map'));
  if (map) writeFileSync('studio/fake-map', '');
  return { opening: map ? [shot(good ? 0.1 : len), shot(1)] : [], ending: [shot(0.3)] };
};
if (schema.includes('"want"') && schema.includes('"flown"')) {
  only('Read');
  await tool('Read', { file_path: 'studio/sheets/1.jpg' });
  const seg = /^- (\S+): (\d+) s/m.exec(text)?.[1];
  const none = { from: { icao: '' }, to: { icao: '' } };
  if (!before)
    await answer({
      say: 'One more look at the plan.',
      want: [
        { seg, at: 2, from: 'game' },
        { seg: '../../edl', at: 2, from: 'game' },
      ],
      flown: none,
      seen: '',
    });
  else if (!existsSync(/studio\/sheets\/_chart-f\d+\.jpg/.exec(text)?.[0] ?? '-'))
    throw new Error('no picture came');
  else if (process.env.FAKE_BLIND === '1')
    await answer({ say: 'Nothing can be read.', want: [], flown: none, seen: '' });
  else
    await answer({
      say: 'From Lisbon to Madeira.',
      want: [],
      flown: {
        from: { icao: 'LPPT', runway: '02', stand: '' },
        to: { icao: 'LPMA', runway: '05', stand: '4' },
        ...{ sid: 'IXIDA 5N', star: 'ABAVI 1P', approach: 'RNP Z' },
      },
      seen: 'The runways and routes are on the flight plan page at 2 s.',
    });
} else if (schema.includes('"purpose"')) {
  only('Read');
  // Goes by the file's name, as the stand-in for a chart says nothing.
  const files = [...text.matchAll(/^- (\S+): "([\w-]+)", from "(.*?)"/gm)];
  const open = [...text.matchAll(/^- ([a-z-]+) \(/gm)]
    .map((m) => m[1])
    .sort((a, b) => b.length - a.length);
  for (const [, file] of files) await tool('Read', { file_path: file });
  await answer({
    say: 'These are charts of your flight.',
    files: files.map(([, file, id, name]) => {
      if (!existsSync(file)) throw new Error(`no picture ${file}`);
      const purpose = open.find((k) => name.toLowerCase().includes(k)) ?? null;
      return {
        ...{ id, purpose, title: purpose ? `As printed on ${name}` : name, publisher: 'AIP' },
        why: purpose ? 'It names the route.' : 'It is the chart of another airport.',
      };
    }),
  });
} else if (schema.includes('"url"')) {
  only('WebSearch,WebFetch');
  await tool('WebSearch', { query: 'Portugal eAIP LPMA AD 2' });
  await tool('WebFetch', { url: 'https://aip.example/charts' });
  const kinds = [...text.matchAll(/^- ([a-z-]+) \(/gm)].map((m) => m[1]);
  const link = (kind, title, file) => ({
    ...{ kind, title, source: 'AIP Portugal (NAV)' },
    ...{ page: 'https://aip.example/charts', url: `https://aip.example/${file}.pdf` },
  });
  // The approach is never listed, and one link is dead, as may happen.
  await answer({
    say: before ? 'There is no other link.' : 'The official list has most of them.',
    charts: kinds
      .filter((k) => k !== 'approach')
      .flatMap((k) => [
        link(k, `The ${k} chart`, k),
        ...(k === 'departure' ? [link(k, 'A chart of another runway', 'other')] : []),
      ])
      .map((c) =>
        process.env.FAKE_GONE === '1' ? { ...c, url: 'https://aip.example/gone.pdf' } : c,
      ),
    missing: kinds.includes('approach')
      ? [{ kind: 'approach', why: 'The list has no approach chart for this runway.' }]
      : [],
  });
} else if (schema.includes('"look"') && schema.includes('"route"')) {
  only('Read');
  const memory = 'studio/fake-charts.json';
  if (!before)
    writeFileSync(
      memory,
      JSON.stringify(
        [...text.matchAll(/^ {2}- (\S+): "([a-z0-9-]+)", (.*?), (\d+) by (\d+) pixels/gm)].map(
          ([, file, id, title, w, h]) => ({ file, id, title, w: Number(w), h: Number(h) }),
        ),
      ),
    );
  const charts = JSON.parse(readFileSync(memory, 'utf8'));
  for (const f of text.match(/studio\/sheets\/_chart-[\w-]+\.jpg/g) ?? [])
    if (!existsSync(f)) throw new Error(`no picture ${f}`);
  await tool('Read', { file_path: charts[0].file });
  await answer({
    say: 'These are the charts of your flight.',
    look: before ? [] : [{ id: charts[0].id, area: '300:300:100:100', page: null }],
    charts: before
      ? charts.map((c) => ({
          id: c.id,
          use: !/another runway/.test(c.title),
          why: /another runway/.test(c.title) ? 'It is for another runway.' : 'It names the route.',
          crop: '500:700:50:50',
          route: [
            { x: 100, y: 100, name: 'IXIDA' },
            // The first try is outside the crop, as a real one may be.
            { x: before === 1 ? 599 : 300, y: 500, name: '' },
          ],
          runway: [
            { x: 300, y: 500 },
            { x: 340, y: 540 },
          ],
          // Said on every chart, as the runway is: the app decides which of them is drawn.
          stand: process.env.FAKE_NO_STAND === '1' ? null : { x: 300, y: 500 },
        }))
      : [],
    done: before > 2,
  });
} else if (schema.includes('"beats"')) {
  // The first move offered for each phase, and one that can't be played where it is put.
  const first = (phase) => new RegExp(`^- (\\S+) \\([^)]*\\b${phase}\\b`, 'm').exec(text)?.[1];
  await answer({
    say: 'A quiet departure, and a coast that comes closer in every shot.',
    beats: [
      { phase: 'Gate', move: first('Gate'), why: 'It shows where the flight begins.' },
      { phase: 'Taxi', move: first('Taxi'), why: 'The aircraft leaves its stand.' },
      { phase: 'Gate', move: first('Cruise'), why: 'This one is in the wrong place.' },
      { phase: 'Cruise', move: first('Cruise'), why: 'The sea all around.' },
    ],
  });
} else if (schema.includes('"opening"') && !schema.includes('"story"')) {
  only('Read');
  // The first try has a shot past the end of its take, as a real one may.
  const [, seg, len] = /^- (\S+): (\d+) s/m.exec(text) ?? [];
  if (seg) writeFileSync('studio/fake.json', JSON.stringify({ take: seg, len }));
  const last = JSON.parse(readFileSync('studio/fake.json', 'utf8'));
  await answer({
    say: 'The low pass opens the film.',
    ...screens(last.take, Number(last.len), before),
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
      // A slow computer films a shorter take, and a clip has to last a second.
      out: Math.max(s(0.62), s(0.5) + 1.2),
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
    ...(schema.includes('"opening"') ? screens(take, len, 1) : {}),
  });
} else if (schema.includes('"findings"')) {
  // Its findings hold changes too, so it is known before them.
  if (reads) await tool('Read', { file_path: 'studio/sheets/_film-1.jpg' });
  await answer({
    verdict: 'A clear little story. The middle needs one more view from outside.',
    findings: [
      {
        clip: 'c2',
        level: 'worth fixing',
        problem: 'The climb is seen from one angle only.',
        fix: 'Say what the climb is about.',
        ops: [
          {
            op: 'change',
            clip: 'c2',
            set: { title: 'Up through the haze' },
            why: 'The viewer knows what to look for.',
          },
        ],
      },
      {
        clip: null,
        level: 'taste',
        problem: 'The ending is quiet.',
        fix: 'Film the parking next time.',
        ops: [],
      },
    ],
  });
} else if (schema.includes('"picture"')) {
  const pictures = text.match(/studio\/sheets\/_short-[\w-]+\.jpg/g) ?? [];
  for (const p of pictures) if (!existsSync(p)) throw new Error(`no picture ${p}`);
  await tool('Read', { file_path: pictures[0] });
  await answer({
    clips: pictures.map((picture, i) => ({
      picture,
      box: i === 1 ? null : { left: 700, top: 400, right: 1100, bottom: 640 },
    })),
  });
} else if (schema.includes('"shorts"') && !schema.includes('"ops"')) {
  const seg = /^- (\S+): (\d+) s/m.exec(text);
  const last = existsSync('studio/fake.json')
    ? JSON.parse(readFileSync('studio/fake.json', 'utf8'))
    : null;
  const take = seg?.[1] ?? last?.take;
  const len = Number(seg?.[2] ?? last?.len);
  const clip = (from, seconds, more) => {
    const at = Math.round(from * (len - seconds - 1) * 10) / 10;
    return {
      ...{ seg: take, in: at, out: at + seconds, layout: 'full', inside: false },
      ...{ title: '', sub: '', text: '', ...more },
    };
  };
  const one = (name, title) => ({
    name,
    caption: 'One runway, one coast, one chance.',
    tags: ['msfs', 'aviation'],
    why: 'It asks a question that the landing answers.',
    clips: [
      // The first try is too slow on purpose, as a real one may be.
      clip(0.7, before ? 2 : 3, { title, sub: 'Lisbon to Madeira' }),
      clip(0.3, 2, {}),
      clip(0.9, 2, { text: 'The coast comes closer in every turn' }),
    ],
  });
  await answer({
    say: 'Three small stories from one flight.',
    shorts: [
      one('Why is this approach so low?', 'So low?'),
      one('It leaves before the sun', 'Awake?'),
      one('The runway at the edge', 'The edge'),
    ],
  });
} else if (schema.includes('"parts"') && schema.includes('"gain"')) {
  // The first track opens the film, the second one takes over with the coast. A third has no place.
  const tracks = [...text.matchAll(/^\{"track":("(?:[^"\\]|\\.)*")/gm)].map((m) =>
    JSON.parse(m[1]),
  );
  const part = (clip, track, from) => ({ clip, track, from, gain: 0, why: 'It keeps the pace.' });
  await answer({
    say: 'It opens calmly, and the coast brings the second piece.',
    parts: [part('intro', tracks[0], 0), part('c3', tracks[1], 1)],
    left: tracks.slice(2).map((track) => ({ track, why: 'Two pieces tell this story.' })),
  });
} else if (schema.includes('"sounds"') && !schema.includes('"ops"')) {
  // Two places for a hit, to be cut out of its file; everything else lies under the coast.
  const files = JSON.parse(/separate takes of one sound:\n(.*)\n/.exec(text)[1]);
  const ideas = JSON.parse(/meant to play: (.*)\n/.exec(text)?.[1] ?? '[]');
  await answer({
    say: 'The coast can be heard now.',
    sounds: files.map(({ file, heard }) => {
      const hit = /hit/i.test(file);
      const place = (clip, from) => ({ clip, after: 0, from, seconds: null });
      return {
        ...{ file, name: hit ? 'Low hit' : 'Waves', role: hit ? 'once' : 'background', gain: 0 },
        idea: ideas.find((i) => i.name === (hit ? 'Low hit' : 'Waves'))?.id ?? null,
        why: /alarm/i.test(file) ? 'No alarm sounded on this flight.' : 'It fits the picture.',
        places: /alarm/i.test(file)
          ? []
          : hit
            ? [place('intro', heard[0][0]), place('outro', heard.at(-1)[0]), place('gone', 0)]
            : [place('c3', 0)],
      };
    }),
  });
} else if (schema.includes('"sounds"') && /radio/i.test(words ?? '')) {
  // The first sound of the film is cut short; one that is not there is asked for too.
  const [first] = [...text.matchAll(/^\{"id":"(e\d+)".*$/gm)].map((m) => JSON.parse(m[0]));
  const place = { ...first?.places[0], seconds: 1 };
  await answer({
    say: first ? 'The sound can end before the captain speaks.' : 'There is no sound to change.',
    ops: [],
    sounds: [
      ...(first
        ? [
            {
              ...{ op: 'change', sound: first.id, set: { places: [place] } },
              why: 'The captain is heard without it.',
            },
          ]
        : []),
      { op: 'leave out', sound: 'e999', why: 'It is not there.' },
    ],
  });
} else if (schema.includes('"effects"')) {
  await answer({
    say: 'Only the coast is missing.',
    effects: [
      {
        ...{ name: 'Waves', role: 'background', places: [{ clip: 'c3', after: 0 }] },
        ...{
          why: 'The sea is on the picture and can’t be heard.',
          search: ['ocean waves', 'surf'],
        },
      },
      {
        ...{ name: 'Low hit', role: 'once', places: [{ clip: 'intro', after: 1 }] },
        ...{ why: 'It gives the title weight.', search: ['low impact'] },
      },
    ],
  });
} else if (schema.includes('"after"') && schema.includes('"lines"')) {
  await answer({
    say: 'Few words, so the engines can breathe.',
    lines: [
      { clip: 'intro', after: 0, text: 'Lisbon, early.' },
      { clip: 'c3', after: 0, text: 'One coast to find.' },
    ],
  });
} else if (schema.includes('"energy"')) {
  await answer({
    say: 'Something light and acoustic. The flight is short and calm, so nothing that pushes.',
    search: ['calm acoustic guitar', 'warm piano strings'],
    styles: ['fingerstyle', 'piano-strings'],
    energy: [
      { clip: 'c2', level: 2 },
      { clip: 'c3', level: 3 },
      { clip: 'outro', level: 0 },
    ],
    hits: ['c2'],
  });
} else if (schema.includes('"style"')) {
  await answer({
    say: 'You like short taxis, and titles that say what is at stake.',
    style: 'Keep the taxi short.\nTitles say what is at stake.',
  });
} else if (schema.includes('"setUp"') && /install/i.test(words ?? '')) {
  // Also what is not missing, or not known: the app has to look for itself.
  await answer({
    say: 'The app installs **music and voice** now.',
    ...(schema.includes('"ops"') ? { ops: [] } : {}),
    setUp: [...(schema.match(/"(?:ffmpeg|skills|sound|music)"/g) ?? [])].map((id) =>
      JSON.parse(id),
    ),
  });
} else if (
  schema.includes('"setUp"') &&
  !schema.includes('"ops"') &&
  !/on the web|the logs/i.test(words ?? '')
) {
  await answer({ say: reply, setUp: [] }, pace);
} else if (words !== null && /on the web|the logs/i.test(words)) {
  const did = /the logs/i.test(words)
    ? [
        await use('Read', { file_path: 'edl.json' }),
        await use('Grep', { pattern: 'touchdown' }),
        await use('Read', { file_path: '../../settings.json' }),
      ]
    : [
        await use('WebSearch', { query: 'Madeira airport wind limits' }),
        await use('WebFetch', { url: 'https://example.com/madeira' }),
      ];
  const say = `The wind limits are on [this page](https://example.com/madeira).\n\n${did.map((x) => `- ${x}`).join('\n')}`;
  if (schema) await answer({ say, ...(schema.includes('"ops"') ? { ops: [] } : {}) });
  else {
    await speak(say);
    end(undefined, { result: say });
  }
} else if (schema.includes('"ops"') && /\bshorts?\b|highlight/i.test(words ?? '')) {
  // What is not there is not in the form, and is not proposed.
  const shorts = [...text.matchAll(/^\{"id":"\d+","name":.*$/gm)].map((m) => JSON.parse(m[0]));
  const [one] = shorts;
  const [first, second] = one?.shots ?? [];
  await answer({
    say: 'The question comes sooner, and the coast is seen from another side.',
    ops: [],
    ...(schema.includes('"highlight"')
      ? {
          highlight: /highlight/i.test(words)
            ? [
                {
                  ...{ op: 'change', clip: 'c1', set: { title: 'Only one runway' } },
                  why: 'It says what is at stake.',
                },
                { op: 'remove', clip: 'c2', why: 'The film without it is quicker.' },
                { op: 'change', clip: 'c99', set: { title: 'Gone' }, why: 'It is not there.' },
              ]
            : [],
        }
      : {}),
    ...(schema.includes('"shorts"')
      ? {
          shorts: /\bshorts?\b/i.test(words)
            ? [
                {
                  ...{ op: 'change', short: one.id, shot: first.id, set: { title: 'One try' } },
                  why: 'The question is in two words.',
                },
                {
                  ...{ op: 'add', short: one.id, after: second.id },
                  set: {
                    ...{ seg: first.seg, in: 1, out: 3, layout: 'full', inside: false },
                    ...{ title: '', sub: '', text: 'From the other side' },
                  },
                  why: 'The turn is seen whole.',
                },
                { op: 'remove', short: one.id, shot: 's99', why: 'It is not there.' },
              ]
            : [],
        }
      : {}),
  });
} else if (schema.includes('"ops"') && /slowly|what is best/i.test(words ?? '')) {
  await answer({ say: reply, ops: [] }, pace);
} else if (schema.includes('"ops"') && words !== null && !/shorter|title|change/i.test(words)) {
  await answer({
    say: 'It opens on the approach because that is the **question** of the film: will it land?',
    ops: [],
  });
} else if (schema.includes('"ops"')) {
  await answer({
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
} else if (words !== null) {
  if (reads) await tool('Read', { file_path: 'studio/sheets/1.jpg' });
  await speak(reply, pace);
  end(undefined, { result: reply });
} else {
  await speak('I read the edit first, then make the thumbnails.');
  await tool('Bash', { command: 'node thumb.mjs', description: 'Making the thumbnails' });
  mkdirSync('publish/videos', { recursive: true });
  mkdirSync('publish/miniatures', { recursive: true });
  // With no slug, the kit has the film already.
  const film = /The slug is `/.test(text);
  const still = (from, at, to) =>
    execFileSync(process.env.FFMPEG, [
      ...['-v', 'error', '-y', '-ss', String(at), '-i', from],
      ...['-frames:v', '1', '-update', '1', to],
    ]);
  const [, source] = /"source" is (\{.*?\})/.exec(text);
  const describe = (id, { youtube, ...x }) =>
    writeFileSync(
      `publish/${id}.json`,
      JSON.stringify({
        ...{ schema: 'publish/1', id, source: JSON.parse(source), language: 'en' },
        rights: { platforms: ['youtube'], credits: [] },
        ...x,
        youtube: { title: youtube.titles[0], category: 'GAMING', madeForKids: false, ...youtube },
      }),
    );
  if (film) {
    copyFileSync('final.mp4', 'publish/videos/lisbon-madeira.mp4');
    for (let i = 1; i <= 5; i++) still('final.mp4', i, `publish/miniatures/0${i}.jpg`);
    writeFileSync('publish/README.md', '# Publish kit\n\nOne long film.\n');
    describe('youtube-lisbon-madeira', {
      kind: 'video',
      video: { file: 'videos/lisbon-madeira.mp4' },
      pictures: {
        pick: 'miniatures/02.jpg',
        all: [1, 2, 3, 4, 5].map((i) => `miniatures/0${i}.jpg`),
      },
      youtube: {
        titles: ['Lisbon to Madeira in one quiet evening', 'The approach pilots talk about'],
        description:
          'From Lisbon to Madeira, in real time.\n\nLivery by [LIVERY AUTHOR]\n\n0:00 Lisbon – Madeira',
        tags: ['msfs', 'madeira approach', 'flight simulator'],
        isAiGeneratedContent: true,
      },
      notes: 'The simulator makes every picture.',
    });
  }
  for (const [, json] of text.matchAll(/(?:THE HIGHLIGHT.*?|- SHORT): (\{.*\})$/gm)) {
    const x = JSON.parse(json);
    const name = x.texts.slice('publish/'.length, -'.json'.length);
    const picture = x.title ? `${name}-cover-1-coast.png` : `${name}-thumb-1-coast.jpg`;
    copyFileSync(x.video, x.copyTo);
    still(x.video, 1, `publish/miniatures/${picture}`);
    const others = x.title
      ? [`${name}-cover-2-turn.png`, `${name}-cover-3-landing.png`]
      : [`${name}-thumb-2-turn.jpg`];
    for (const [i, f] of others.entries()) still(x.video, 1.5 + i / 2, `publish/miniatures/${f}`);
    const words = x.title
      ? `${x.text}\n\nWatch the full flight: [LINK TO THE FULL FLIGHT]\n\n${x.tags.map((t) => `#${t}`).join(' ')}`
      : 'The flight in one minute.\n\n[LINK TO THE FULL FLIGHT]';
    describe(name, {
      kind: x.title ? 'short' : 'highlight',
      video: { file: `videos/${name}.mp4` },
      pictures: {
        pick: `miniatures/${picture}`,
        all: [picture, ...others].map((f) => `miniatures/${f}`),
      },
      youtube: {
        titles: [x.title ?? 'Lisbon to Madeira in one minute'],
        description: `${words}${x.credit ? `\n\n${x.credit}` : ''}`,
        tags: x.tags ?? ['msfs'],
        isAiGeneratedContent: false,
      },
      rights: { platforms: ['youtube'], credits: x.credit ? [x.credit] : [] },
    });
  }
  const scripts = new URL('./skills/studio/scripts/', import.meta.url);
  execFileSync(process.execPath, [fileURLToPath(new URL('publish.mjs', scripts)), '.', '--write']);
  await speak('The kit is in **publish/**: five thumbnails and the texts.');
  end(undefined, { result: 'The kit is in **publish/**: five thumbnails and the texts.' });
}
