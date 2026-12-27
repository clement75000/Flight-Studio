import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Abilities } from '@flight-studio/core';
import { decider, openGate, toolsFor, wishOf, type AskUser, type Gate } from './gate';

const tmp = mkdtempSync(join(tmpdir(), 'gate-'));
const dir = join(tmp, 'flight');
beforeAll(() => {
  for (const d of ['studio/sheets', 'logs']) mkdirSync(join(dir, d), { recursive: true });
  mkdirSync(join(tmp, 'flight-2'));
  for (const f of ['studio/sheets/1.jpg', 'logs/a.jsonl', '../flight-2/b.txt', '../key'])
    writeFileSync(join(dir, f), 'x');
  symlinkSync(join(tmp, 'flight-2'), join(dir, 'studio/sheets/way-out'), 'junction');
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const may = (o: Partial<Abilities> = {}): Abilities => ({
  ...{ web: 'on', flight: 'on', install: 'on' },
  ...o,
});
const never: AskUser = () => Promise.reject(new Error('nobody is asked'));

it('shows the user the whole of what Claude wants, and where a file really is', () => {
  expect(wishOf(dir, 'Read', { file_path: join(dir, 'logs', 'a.jsonl') })).toMatchObject({
    ability: 'flight',
    detail: 'logs/a.jsonl',
  });
  expect(wishOf(dir, 'Read', { file_path: 'studio/sheets/1.jpg' })).toMatchObject({
    ability: null,
  });
  expect(wishOf(dir, 'Read', { file_path: 'studio/sheets/../../logs/a.jsonl' })).toMatchObject({
    ability: 'flight',
  });
  expect(wishOf(dir, 'Grep', { pattern: 'x' })).toMatchObject({ ability: 'flight', detail: 'x' });
  expect(wishOf(dir, 'Grep', { pattern: 'x', path: 'logs' })).toMatchObject({
    detail: 'x in logs',
  });
  const url = `https://example.com/?q=${'a'.repeat(1000)}`;
  expect(wishOf(dir, 'WebFetch', { url })).toMatchObject({ ability: 'web', detail: url });
  expect(wishOf(dir, 'WebFetch', { url: url.repeat(3) })).toHaveProperty('no');
});

it('never leaves the flight, whatever is allowed', async () => {
  const decide = decider(dir, may(), never);
  for (const path of [
    '../key',
    '../flight-2/b.txt',
    join(tmp, 'key'),
    'studio/sheets/way-out/b.txt',
    'logs/not-there',
    '//127.0.0.1/share/x',
    '\\\\127.0.0.1\\share\\x',
    '.',
    '',
  ])
    expect((await decide('Read', { file_path: path })).allow, path).toBe(false);
  for (const path of ['..', tmp, 'studio/sheets/way-out', '\\\\127.0.0.1\\share'])
    expect((await decide('Grep', { pattern: 'x', path })).allow, path).toBe(false);
  for (const tool of ['Bash', 'Write', 'Edit', 'Glob', 'mcp__studio__allow', 'constructor'])
    expect((await decide(tool, { command: 'x', file_path: 'logs/a.jsonl' })).allow).toBe(false);
  expect(await decide('Read', { file_path: 'logs/a.jsonl' })).toEqual({ allow: true });
});

it('goes by each setting: off is no, on is yes, and ask is what the user says', async () => {
  const log = { file_path: 'logs/a.jsonl' };
  const off = decider(dir, may({ web: 'off', flight: 'off' }), never);
  expect((await off('Read', log)).allow).toBe(false);
  expect((await off('WebSearch', { query: 'x' })).allow).toBe(false);
  expect((await off('Read', { file_path: 'studio/sheets/1.jpg' })).allow).toBe(true);

  const ask = vi.fn<AskUser>();
  const decide = decider(dir, may({ web: 'ask', flight: 'ask' }), ask);
  ask.mockResolvedValueOnce('once').mockResolvedValueOnce('refused').mockResolvedValueOnce('late');
  expect((await decide('Read', log)).allow).toBe(true);
  expect(await decide('Read', log)).toMatchObject({
    allow: false,
    why: expect.stringContaining('refused') as string,
  });
  expect((await decide('Read', log)).allow).toBe(false);
  expect(ask).toHaveBeenCalledTimes(3);
  // Until it has answered: for this ability only.
  ask.mockResolvedValueOnce('answer').mockResolvedValueOnce('refused');
  expect((await decide('Read', log)).allow).toBe(true);
  expect((await decide('Grep', { pattern: 'x' })).allow).toBe(true);
  expect(ask).toHaveBeenCalledTimes(4);
  expect((await decide('WebSearch', { query: 'x' })).allow).toBe(false);
});

it('offers only the tools that are not off', () => {
  const all = { sheets: true, flight: true };
  expect(toolsFor(may({ flight: 'ask' }), all)).toEqual(['Read', 'Grep', 'WebSearch', 'WebFetch']);
  expect(toolsFor(may({ flight: 'off' }), all)).toEqual(['Read', 'WebSearch', 'WebFetch']);
  expect(toolsFor(may({ web: 'off' }), { sheets: false, flight: false })).toEqual([]);
});

it('knows only the request it was opened for, and answers no when it does not understand', async () => {
  const gate: Gate = await openGate(
    (_, { ok }) => Promise.resolve(ok ? { allow: true } : { allow: false, why: 'No.' }),
    1000,
  );
  const { url, headers, timeout } = (
    JSON.parse(gate.servers) as {
      mcpServers: Record<string, { url: string; headers: Record<string, string>; timeout: number }>;
    }
  ).mcpServers['studio']!;
  expect(new URL(url).hostname).toBe('127.0.0.1');
  expect(timeout).toBeGreaterThan(1000);
  const post = (body: unknown, h = headers) =>
    fetch(url, { method: 'POST', headers: h, body: JSON.stringify(body) });
  const call = (args: unknown) =>
    post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'allow', arguments: args },
    });
  expect((await post({ id: 1, method: 'tools/list' }, {})).status).toBe(401);
  expect((await post({ id: 1, method: 'tools/list' }, { Authorization: 'Bearer x' })).status).toBe(
    401,
  );
  expect((await fetch(url, { headers })).status).toBe(405);
  const said = async (r: Response) =>
    JSON.parse(
      ((await r.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as object;
  expect(await said(await call({ tool_name: 'Read', input: { ok: 1 } }))).toEqual({
    behavior: 'allow',
    updatedInput: { ok: 1 },
  });
  expect(await said(await call({ tool_name: 'Read', input: {} }))).toEqual({
    behavior: 'deny',
    message: 'No.',
  });
  for (const odd of [{ tool_name: 'Read' }, null])
    expect(await (await call(odd)).json()).toHaveProperty('error');
  gate.close();
  await expect(post({ id: 1, method: 'tools/list' })).rejects.toThrow();
});
