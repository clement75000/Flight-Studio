import { execFile, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  fieldSoFar,
  thinkingFor,
  type ChatKind,
  type SetupId,
  type SpentRow,
  type Thinking,
} from '@flight-studio/core';
import { killTree, probeOf, type Step } from '@flight-studio/media';
import type { Config } from './config';
import { GATE_TOOL, openGate, type AskUser, type Decide, type Gate } from './gate';
import { Refused } from './refused';
import { keepLimits } from './usage';

/** Only what the publish step's scripts need. Every other command is refused by Claude Code itself. */
const PUBLISH_TOOLS = [
  'Bash(node *)',
  'Bash(ffmpeg *)',
  'Bash(ffprobe *)',
  'Bash(python *)',
  'Bash(ls *)',
  'Bash(mkdir *)',
  'Bash(cp *)',
  'Skill',
  'Read',
  'Glob',
  'Grep',
  'Edit',
  'Write',
];
const STALL_MS = 15 * 60_000;
/** How long Claude waits for a yes or a no. The queue and the next recording wait with it, so not for ever. */
export const PATIENCE_MS = 5 * 60_000;

const usageRow = z.object({
  inputTokens: z.number().default(0),
  outputTokens: z.number().default(0),
  cacheReadInputTokens: z.number().default(0),
  cacheCreationInputTokens: z.number().default(0),
  costUSD: z.number().default(0),
});
const eventSchema = z.looseObject({
  type: z.string(),
  subtype: z.string().optional(),
  session_id: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.unknown().optional(),
  structured_output: z.unknown().optional(),
  modelUsage: z.record(z.string(), usageRow).optional(),
  errors: z.array(z.string()).optional().catch(undefined),
  /** Set on what a helper of Claude's says: not the answer. */
  parent_tool_use_id: z.string().nullish().catch(undefined),
  message: z
    .looseObject({
      content: z
        .array(
          z.looseObject({
            type: z.string(),
            name: z.string().optional(),
            text: z.string().optional(),
            input: z.looseObject({}).optional(),
          }),
        )
        .optional(),
    })
    .optional()
    .catch(undefined),
  /** With --include-partial-messages: a piece of the answer. */
  event: z
    .looseObject({
      type: z.string(),
      content_block: z.looseObject({ type: z.string(), name: z.string().optional() }).optional(),
      delta: z
        .looseObject({ text: z.string().optional(), partial_json: z.string().optional() })
        .optional(),
    })
    .optional()
    .catch(undefined),
});
type Event = z.infer<typeof eventSchema>;
type Block = NonNullable<NonNullable<Event['message']>['content']>[number];
type Usage = Record<string, z.infer<typeof usageRow>>;

export interface Ask {
  readonly flight: string;
  /** Its model and effort are chosen under Settings. */
  readonly kind: ChatKind;
  readonly what: string;
  readonly text: string;
  /**
   * `none`: words only. `look`: may read this flight's contact sheets. `web`: may search and read the web, and has
   * no files and no commands. `talk`: what `gate` allows, each time it is used (ADR 0023). `publish`: may run the studio skill.
   */
  readonly may: 'none' | 'look' | 'web' | 'talk' | 'publish';
  /** The tools of a conversation, and who says yes or no to each use of one. */
  readonly gate?: { readonly tools: readonly string[]; readonly decide: Decide };
  /** Works without ffmpeg and the skills, so that Claude can be asked to install them. */
  readonly bare?: boolean;
  /** Whose colours and profile the studio scripts use. */
  readonly product?: string;
  readonly schema?: z.ZodType;
  readonly session?: Session;
  readonly step: Step;
  /** Keeps the conversation, as it happens. */
  readonly talk?: Talk;
  /** The folder that keeps the costs, when it is not the one Claude works in. */
  readonly book?: string;
}
/** Where a request is written down for the user to read. */
export interface Talk {
  prompt(text: string): void;
  session(s: Session): void;
  step(text: string, detail: string): void;
  /** The answer being written, whole so far. */
  writing(text: string): void;
  say(text: string): void;
  /** The studio sends the answer back, for this reason. */
  again(text: string): void;
  /** Changes to the film that wait for the user. */
  offer(changes: number): void;
  /** Asks the user whether Claude may do something, and waits for the answer. */
  ask: AskUser;
  /** A missing part that the app installs now. */
  setUp(part: SetupId): void;
  spent(cost: number, tokens: number): void;
}
/** Claude Code no longer has the conversation it was asked to continue. */
export class SessionGone extends Error {}
/** A conversation: Claude Code reports running totals, so the last ones are kept to take off. */
export interface Session {
  id: string;
  totals: Usage;
}
export interface Answer {
  readonly text: string;
  readonly data: unknown;
  readonly session: Session;
}

export const tokensOf = (u: z.infer<typeof usageRow>): number =>
  u.inputTokens + u.outputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens;
/** What one request used: running totals minus those before it, unless the count started again. */
export function spentSince(now: Usage, before: Usage): Omit<SpentRow, 'what' | 'at'>[] {
  return Object.entries(now)
    .map(([model, u]) => {
      const b = before[model];
      const old = b && b.costUSD <= u.costUSD && b.outputTokens <= u.outputTokens ? b : null;
      return {
        model,
        tokens: tokensOf(u) - (old ? tokensOf(old) : 0),
        cost: u.costUSD - (old?.costUSD ?? 0),
        split: {
          in: u.inputTokens - (old?.inputTokens ?? 0),
          out: u.outputTokens - (old?.outputTokens ?? 0),
          read: u.cacheReadInputTokens - (old?.cacheReadInputTokens ?? 0),
          write: u.cacheCreationInputTokens - (old?.cacheCreationInputTokens ?? 0),
        },
      };
    })
    .filter((r) => r.tokens > 0 || r.cost > 0);
}

export function argsFor(
  a: Pick<Ask, 'may' | 'gate' | 'schema' | 'session'>,
  o: Thinking & { cap: number | null; plugin: string; partial?: boolean; servers?: string },
): string[] {
  // Nothing of the user's own setup (hooks, servers, settings) runs in the studio's requests.
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    ...(o.partial === false ? [] : ['--include-partial-messages']),
    '--setting-sources',
    '',
    '--strict-mcp-config',
  ];
  if (a.may === 'none') args.push('--tools', '');
  if (a.may === 'look') args.push('--tools', 'Read', '--allowedTools', 'Read(./studio/sheets/**)');
  if (a.may === 'web')
    args.push('--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch');
  if (a.may === 'talk') {
    const tools = a.gate?.tools ?? [];
    args.push('--tools', tools.join(','));
    // Reading in the folder needs no permission of its own, so every use is made to ask. With nobody to ask: no.
    if (tools.length) args.push('--settings', JSON.stringify({ permissions: { ask: tools } }));
    if (tools.length && o.servers)
      args.push('--mcp-config', o.servers, '--permission-prompt-tool', GATE_TOOL);
  }
  if (a.may === 'publish')
    args.push(
      '--permission-mode',
      'acceptEdits',
      '--plugin-dir',
      o.plugin,
      '--allowedTools',
      PUBLISH_TOOLS.join(','),
    );
  if (a.schema) {
    // Claude Code refuses a schema that names its dialect.
    const { $schema: _dialect, ...schema } = z.toJSONSchema(a.schema, { io: 'input' });
    args.push('--json-schema', JSON.stringify(schema));
  }
  if (a.session?.id) args.push('--resume', a.session.id);
  if (o.model) args.push('--model', o.model);
  if (o.effort) args.push('--effort', o.effort);
  if (o.cap) args.push('--max-budget-usd', String(o.cap));
  return args;
}

/** What a step of Claude's is, in words, and what it was about. */
export function stepOf(b: Block): { text: string; detail: string } | null {
  if (b.type !== 'tool_use') return null;
  const of = (k: string) => {
    const v = b.input?.[k];
    return typeof v === 'string' ? v : '';
  };
  const file = of('file_path').split(/[\\/]/).at(-1) ?? '';
  switch (b.name) {
    case 'Read':
      return {
        text: /\.(jpe?g|png)$/i.test(file)
          ? 'Claude is looking at the footage'
          : 'Claude is reading a file of the flight',
        detail: file,
      };
    case 'Grep':
      return {
        text: 'Claude is searching the files of the flight',
        detail: of('pattern').slice(0, 400),
      };
    case 'Bash':
      return {
        text: of('description').slice(0, 120) || 'Claude is running a command',
        detail: of('command').slice(0, 400),
      };
    case 'WebSearch':
      return { text: 'Claude is searching the web', detail: of('query').slice(0, 400) };
    case 'WebFetch':
      return { text: 'Claude is reading a page', detail: of('url').slice(0, 400) };
    case 'Write':
    case 'Edit':
      return { text: 'Claude is writing', detail: file };
    case 'StructuredOutput':
      return { text: 'Claude is writing its answer', detail: '' };
    default:
      return null;
  }
}

/** Our environment without the traces of a Claude Code session the app may have been started from. */
function claudeEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT'])
    Reflect.deleteProperty(env, k);
  return env;
}

/** `claude auth status` came with 2.1.41. An older one would take the words for a request, and spend it. */
const AUTH_SINCE = [2, 1, 41];
export function canTellAuth(version: string): boolean {
  const v = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim())?.slice(1).map(Number);
  if (!v) return false;
  const i = v.findIndex((n, k) => n !== AUTH_SINCE[k]);
  return i < 0 || (v[i] ?? 0) > (AUTH_SINCE[i] ?? 0);
}
/** Whether Claude Code is signed in, as it says itself. Makes no request. */
export async function signedIn(
  command: readonly string[],
  cwd: string,
): Promise<'signed-in' | 'signed-out' | 'unknown'> {
  const [program = '', ...before] = command;
  const say = (args: string[]) =>
    new Promise<string>((resolve) => {
      const p = execFile(
        program,
        [...before, ...args],
        { cwd, env: claudeEnv(), windowsHide: true, timeout: 15_000 },
        // Signed out ends with an error code, and still says so in words.
        (_e, out) => {
          resolve(out);
        },
      );
      p.stdin?.on('error', () => {});
      p.stdin?.end();
    });
  if (!canTellAuth(await say(['--version']))) return 'unknown';
  try {
    const r = z.object({ loggedIn: z.boolean() }).parse(JSON.parse(await say(['auth', 'status'])));
    return r.loggedIn ? 'signed-in' : 'signed-out';
  } catch {
    return 'unknown';
  }
}

/** Follows the stream of one request: whole messages always, and their pieces when the CLI sends them. */
function listen(a: Ask): (e: Event) => void {
  let words = '';
  let json: string | null = null;
  return (e) => {
    if (e.type === 'system' && e.subtype === 'init' && e.session_id)
      a.talk?.session({ id: e.session_id, totals: a.session?.totals ?? {} });
    if (e.parent_tool_use_id) return;
    if (e.type === 'stream_event') {
      if (e.event?.type === 'content_block_start') {
        words = '';
        if (e.event.content_block?.type === 'text') a.step.say('Claude is writing', null);
        json = e.event.content_block?.name === 'StructuredOutput' ? '' : null;
      }
      if (e.event?.type !== 'content_block_delta') return;
      const { text, partial_json } = e.event.delta ?? {};
      if (text) a.talk?.writing((words += text));
      else if (partial_json && json !== null) {
        json += partial_json;
        const so = fieldSoFar(json, ['say', 'story', 'verdict']);
        if (so) a.talk?.writing(so);
      }
      return;
    }
    if (e.type !== 'assistant') return;
    let told = false;
    for (const b of e.message?.content ?? []) {
      if (b.type === 'text' && b.text?.trim()) a.talk?.say(b.text);
      const step = stepOf(b);
      if (!step) continue;
      if (!told) a.step.say(step.text, null);
      told = true;
      if (b.name !== 'StructuredOutput') a.talk?.step(step.text, step.detail);
    }
  };
}

/** False once this computer's Claude Code turned out not to know the option. */
let partial = true;

/** Asks Claude through Claude Code, with the user's own account. */
export async function ask(config: Config, dir: string, a: Ask): Promise<Answer> {
  const gate = a.gate?.tools.length ? await openGate(a.gate.decide, PATIENCE_MS) : null;
  try {
    return await run(config, dir, a, gate);
  } finally {
    gate?.close();
  }
}
async function run(config: Config, dir: string, a: Ask, gate: Gate | null): Promise<Answer> {
  const [program = '', ...before] = config.claude;
  const { cap } = config.settings;
  const thinking = thinkingFor(config.settings, a.kind);
  const { ffmpeg, skills } = a.bare ? config.have : config.tools;
  const args = [
    ...before,
    ...argsFor(a, {
      ...{ ...thinking, cap, plugin: skills ? dirname(skills) : '', partial },
      ...(gate ? { servers: gate.servers } : {}),
    }),
  ];
  const env: NodeJS.ProcessEnv = {
    ...claudeEnv(),
    ...(ffmpeg ? { FFMPEG: ffmpeg, FFPROBE: probeOf(ffmpeg) } : {}),
    ...(a.product ? { MEDIA_PRODUCT: a.product } : {}),
    // Claude Code would give up on a question after five minutes without a word.
    ...(gate ? { CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0' } : {}),
  };
  const book = join(a.book ?? dir, 'studio');
  mkdirSync(dir, { recursive: true });
  a.step.signal.throwIfAborted();
  a.step.say('Claude is thinking', null);
  const hear = listen(a);
  const { result, words } = await new Promise<{ result: Event | null; words: string }>(
    (resolve, reject) => {
      const p = spawn(program, args, {
        cwd: dir,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let result: Event | null = null;
      let words = '';
      let rest = '';
      let stalled = false;
      let timer = setTimeout(stall, STALL_MS);
      function stall() {
        stalled = true;
        killTree(p.pid);
      }
      const stop = () => {
        killTree(p.pid);
      };
      a.step.signal.addEventListener('abort', stop, { once: true });
      p.stdout.setEncoding('utf8').on('data', (d: string) => {
        clearTimeout(timer);
        timer = setTimeout(stall, STALL_MS);
        const lines = (rest + d).split('\n');
        rest = lines.pop() ?? '';
        for (const l of lines) read(l);
      });
      const read = (l: string) => {
        let raw: unknown;
        try {
          raw = JSON.parse(l);
        } catch {
          return;
        }
        const e = eventSchema.safeParse(raw);
        if (!e.success) return;
        if (e.data.type === 'result') result = e.data;
        if (e.data.type === 'rate_limit_event') keepLimits(config.data, raw);
        hear(e.data);
      };
      p.stderr.setEncoding('utf8').on('data', (d: string) => {
        words = (words + d).slice(-2000);
      });
      p.on('error', (e) => {
        reject(new Refused(503, `Claude Code could not start: ${e.message}`));
      });
      p.on('close', () => {
        clearTimeout(timer);
        read(rest);
        a.step.signal.removeEventListener('abort', stop);
        if (a.step.signal.aborted) reject(new Error('Stopped'));
        else if (stalled)
          reject(
            new Error('Claude said nothing for 15 minutes, so the request was ended. Try again.'),
          );
        else resolve({ result, words });
      });
      p.stdin.on('error', () => {});
      a.talk?.prompt(a.text);
      p.stdin.end(a.text);
    },
  );
  if (!result && partial && /unknown option.*include-partial-messages/i.test(words)) {
    partial = false;
    return run(config, dir, a, gate);
  }
  if (!result && /unknown option.*--effort/i.test(words))
    throw new Error(
      'Your Claude Code is too old to set the effort. Update it, or choose “Claude Code’s own choice” for the effort under Settings.',
    );
  const text = typeof result?.result === 'string' ? result.result : '';
  if (
    a.session &&
    [words, text, ...(result?.errors ?? [])].some((t) =>
      /No conversation found with session/i.test(t),
    )
  )
    throw new SessionGone('Claude Code no longer has this conversation.');
  const totals: Usage = { ...(a.session?.totals ?? {}), ...(result?.modelUsage ?? {}) };
  mkdirSync(book, { recursive: true });
  const at = Date.now(); // one time per request: it may use more than one model
  const rows = spentSince(result?.modelUsage ?? {}, a.session?.totals ?? {});
  for (const r of rows)
    appendFileSync(join(book, 'spent.jsonl'), `${JSON.stringify({ what: a.what, ...r, at })}\n`);
  const session = { id: result?.session_id ?? a.session?.id ?? '', totals };
  if (result && session.id) a.talk?.session(session);
  a.talk?.spent(
    rows.reduce((n, r) => n + r.cost, 0),
    rows.reduce((n, r) => n + r.tokens, 0),
  );
  if (!result)
    throw new Error(
      `Claude Code ended without an answer. ${words.trim().split('\n').at(-1) ?? ''}`.trim(),
    );
  if (result.subtype === 'error_max_budget_usd')
    throw new Error(
      'It reached the cost limit you set for one request. Raise it under Settings, or try again.',
    );
  if (result.is_error || (result.subtype && result.subtype !== 'success'))
    throw new Error(text || `Claude Code stopped with an error (${result.subtype ?? 'unknown'}).`);
  if (a.schema && result.structured_output === undefined) {
    writeFileSync(join(book, 'last-answer.txt'), text);
    throw new Error('Claude answered in a form the studio could not read. Try again.');
  }
  return {
    text,
    data: result.structured_output,
    session,
  };
}
