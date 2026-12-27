import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { Abilities, Ability, Permit } from '@flight-studio/core';
import { onNetwork } from './flights';

/** What Claude wants to do, in words for the user. `ability` null: always allowed. */
export type Wish =
  | {
      readonly ability: Exclude<Ability, 'install'> | null;
      readonly text: string;
      readonly detail: string;
    }
  | { readonly no: string };
export type Verdict = { readonly allow: true } | { readonly allow: false; readonly why: string };
export type Decide = (tool: string, input: Readonly<Record<string, unknown>>) => Promise<Verdict>;
/** Puts a question to the user, and waits. */
export type AskUser = (ability: Ability, text: string, detail: string) => Promise<Permit | 'late'>;

/** Longer than any honest search or address: the user has to be able to read what they allow. */
const MOST_DETAIL = 2000;
const NOT_HERE = 'That file is not in this flight. Only files of this flight can be read.';

/** Where a path really leads, from the folder and with `/`; null when that is outside it or nowhere. */
function inside(dir: string, path: string): string | null {
  // Only looking at another computer's folder would already sign in there.
  if (onNetwork(path)) return null;
  try {
    const way = relative(realpathSync.native(dir), realpathSync.native(resolve(dir, path)));
    return way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way)
      ? null
      : way.replaceAll(sep, '/');
  } catch {
    return null;
  }
}

/** What a tool call of Claude's comes down to. A tool that is not known here is refused. */
export function wishOf(dir: string, tool: string, input: Readonly<Record<string, unknown>>): Wish {
  const of = (k: string) => {
    const v = input[k];
    return typeof v === 'string' ? v : '';
  };
  const web = (text: string, detail: string): Wish =>
    detail.length > MOST_DETAIL
      ? { no: 'That is too long to show to the pilot. Make it shorter.' }
      : { ability: 'web', text, detail };
  switch (tool) {
    case 'Read': {
      const file = of('file_path') && inside(dir, of('file_path'));
      if (!file) return { no: NOT_HERE };
      return {
        ability: file.startsWith('studio/sheets/') ? null : 'flight',
        text: 'Claude wants to read a file of this flight',
        detail: file,
      };
    }
    case 'Grep': {
      const where = inside(dir, of('path') || '.');
      if (where === null) return { no: NOT_HERE };
      return {
        ability: 'flight',
        text: 'Claude wants to search the files of this flight',
        detail: `${of('pattern').slice(0, MOST_DETAIL)}${where && ` in ${where}`}`,
      };
    }
    case 'WebSearch':
      return web('Claude wants to search the web', of('query'));
    case 'WebFetch':
      return web('Claude wants to read a web page', of('url'));
    default:
      return { no: 'You can’t use this here.' };
  }
}

/** The tools a conversation gets, by what the user allows. What is off is not even offered. */
export function toolsFor(
  may: Abilities,
  { sheets, flight }: { sheets: boolean; flight: boolean },
): string[] {
  const files = flight && may.flight !== 'off';
  return [
    ...(sheets || files ? ['Read'] : []),
    ...(files ? ['Grep'] : []),
    ...(may.web !== 'off' ? ['WebSearch', 'WebFetch'] : []),
  ];
}

/** Says yes or no to each tool call of one request, by the user's settings, and asks them where they want that. */
export function decider(dir: string, may: Abilities, ask: AskUser): Decide {
  const given = new Set<Ability>();
  return async (tool, input) => {
    const wish = wishOf(dir, tool, input);
    if ('no' in wish) return { allow: false, why: wish.no };
    const { ability, text, detail } = wish;
    if (!ability || may[ability] === 'on' || given.has(ability)) return { allow: true };
    if (may[ability] === 'off')
      return {
        allow: false,
        why: 'The pilot turned this off under Settings. Answer with what you have.',
      };
    const how = await ask(ability, text, detail);
    if (how === 'answer') given.add(ability);
    if (how === 'once' || how === 'answer') return { allow: true };
    return {
      allow: false,
      why:
        how === 'late'
          ? 'The pilot is not there to allow this. Answer with what you have, and say what you could not look at.'
          : 'The pilot refused this. Answer with what you have, and don’t ask for it again.',
    };
  };
}

const NAME = 'studio';
const TOOL = 'allow';
/** What Claude Code calls it by. */
export const GATE_TOOL = `mcp__${NAME}__${TOOL}`;
const MOST_BYTES = 1_000_000;
const message = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.looseObject({}).optional(),
});
const start = z.object({ protocolVersion: z.string() });
const call = z.object({
  name: z.literal(TOOL),
  arguments: z.object({ tool_name: z.string(), input: z.record(z.string(), z.unknown()) }),
});

export interface Gate {
  /** For `--mcp-config`. */
  readonly servers: string;
  close(): void;
}
/**
 * Where Claude Code asks before each tool call of one request (`--permission-prompt-tool`): a small MCP server with
 * one tool, on this computer only, that knows nobody but the one it was opened for. Whatever goes wrong here is a no.
 */
export async function openGate(decide: Decide, patience: number): Promise<Gate> {
  const key = `Bearer ${randomBytes(24).toString('hex')}`;
  const answer = async (m: z.infer<typeof message>): Promise<object | null> => {
    switch (m.method) {
      case 'initialize':
        return {
          protocolVersion: start.parse(m.params).protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: NAME, version: '1' },
        };
      case 'tools/list':
        return {
          tools: [
            {
              name: TOOL,
              description: 'Asks the pilot whether a tool may be used.',
              inputSchema: { type: 'object' },
            },
          ],
        };
      case 'tools/call': {
        const { tool_name, input } = call.parse(m.params).arguments;
        const v = await decide(tool_name, input);
        const said = v.allow
          ? { behavior: 'allow', updatedInput: input }
          : { behavior: 'deny', message: v.why };
        return { content: [{ type: 'text', text: JSON.stringify(said) }] };
      }
      default:
        return null;
    }
  };
  const server = createServer((q, r) => {
    const end = (status: number, body?: object) => {
      r.writeHead(status, { 'content-type': 'application/json' });
      r.end(body && JSON.stringify(body));
    };
    if (q.headers.authorization !== key) {
      end(401);
      return;
    }
    if (q.method !== 'POST') {
      end(405);
      return;
    }
    let text = '';
    q.setEncoding('utf8');
    q.on('data', (d: string) => {
      text += d;
      if (text.length > MOST_BYTES) q.destroy();
    });
    q.on('end', () => {
      void (async () => {
        let id: string | number | undefined;
        try {
          const m = message.parse(JSON.parse(text));
          id = m.id;
          if (id === undefined) {
            end(202);
            return;
          }
          const result = await answer(m);
          end(
            200,
            result
              ? { jsonrpc: '2.0', id, result }
              : { jsonrpc: '2.0', id, error: { code: -32601, message: 'Not known here' } },
          );
        } catch {
          end(200, {
            jsonrpc: '2.0',
            id: id ?? null,
            error: { code: -32602, message: 'Not understood' },
          });
        }
      })();
    });
  });
  // A question may stay open far longer than a web request does.
  server.requestTimeout = 0;
  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  return {
    servers: JSON.stringify({
      mcpServers: {
        [NAME]: {
          type: 'http',
          url: `http://127.0.0.1:${port}/`,
          headers: { Authorization: key },
          timeout: patience + 60_000,
        },
      },
    }),
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
