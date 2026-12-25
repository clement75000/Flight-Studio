import { execFile, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { SpentRow } from '@flight-studio/core';
import { killTree, type Step } from '@flight-studio/media';
import type { Config } from './config';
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
});
type Event = z.infer<typeof eventSchema>;
type Usage = Record<string, z.infer<typeof usageRow>>;

export interface Ask {
  readonly flight: string;
  readonly what: string;
  readonly text: string;
  /** `none`: words only. `look`: may read this flight's files. `publish`: may run the studio skill. */
  readonly may: 'none' | 'look' | 'publish';
  /** Whose colours and profile the studio scripts use. */
  readonly product?: string;
  readonly schema?: z.ZodType;
  readonly session?: Session;
  readonly step: Step;
}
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
  a: Pick<Ask, 'may' | 'schema' | 'session'>,
  o: { model: string; cap: number | null; plugin: string },
): string[] {
  // Nothing of the user's own setup (hooks, servers, settings) runs in the studio's requests.
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--setting-sources',
    '',
    '--strict-mcp-config',
  ];
  if (a.may === 'none') args.push('--tools', '');
  if (a.may === 'look') args.push('--tools', 'Read', '--allowedTools', 'Read(./studio/sheets/**)');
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
  if (o.cap) args.push('--max-budget-usd', String(o.cap));
  return args;
}

function doing(e: Event): string | null {
  for (const b of e.message?.content ?? []) {
    if (b.type !== 'tool_use') continue;
    const i = b.input ?? {};
    if (b.name === 'Read') return 'Claude is looking at the footage';
    if (b.name === 'Bash' && typeof i['description'] === 'string')
      return i['description'].slice(0, 120);
    if (b.name === 'Write' || b.name === 'Edit') return 'Claude is writing';
    if (b.name === 'StructuredOutput') return 'Claude is writing its answer';
  }
  return null;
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

/** Asks Claude through Claude Code, with the user's own account. */
export async function ask(config: Config, dir: string, a: Ask): Promise<Answer> {
  const [program = '', ...before] = config.claude;
  const { model, cap } = config.settings;
  const args = [...before, ...argsFor(a, { model, cap, plugin: dirname(config.tools.skills) })];
  const env: NodeJS.ProcessEnv = {
    ...claudeEnv(),
    FFMPEG: config.tools.ffmpeg,
    FFPROBE: config.tools.ffprobe,
    ...(a.product ? { MEDIA_PRODUCT: a.product } : {}),
  };
  a.step.say('Claude is thinking', null);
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
        const text = doing(e.data);
        if (text) a.step.say(text, null);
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
      p.stdin.end(a.text);
    },
  );
  const totals: Usage = { ...(a.session?.totals ?? {}), ...(result?.modelUsage ?? {}) };
  mkdirSync(join(dir, 'studio'), { recursive: true });
  const at = Date.now(); // one time per request: it may use more than one model
  for (const r of spentSince(result?.modelUsage ?? {}, a.session?.totals ?? {}))
    appendFileSync(
      join(dir, 'studio', 'spent.jsonl'),
      `${JSON.stringify({ what: a.what, ...r, at })}\n`,
    );
  if (!result)
    throw new Error(
      `Claude Code ended without an answer. ${words.trim().split('\n').at(-1) ?? ''}`.trim(),
    );
  const text = typeof result.result === 'string' ? result.result : '';
  if (result.subtype === 'error_max_budget_usd')
    throw new Error(
      'It reached the cost limit you set for one request. Raise it under Settings, or try again.',
    );
  if (result.is_error || (result.subtype && result.subtype !== 'success'))
    throw new Error(text || `Claude Code stopped with an error (${result.subtype ?? 'unknown'}).`);
  if (a.schema && result.structured_output === undefined) {
    writeFileSync(join(dir, 'studio', 'last-answer.txt'), text);
    throw new Error('Claude answered in a form the studio could not read. Try again.');
  }
  return {
    text,
    data: result.structured_output,
    session: { id: result.session_id ?? a.session?.id ?? '', totals },
  };
}
