import { expect, it } from 'vitest';
import type { AppState, Connections } from '@flight-studio/core';
import { rowsOf, serverSign, sumUp, type Link } from './connections';

const ALL: Connections = {
  simulator: 'up',
  camera: 'up',
  claude: 'signed-in',
  remoteCockpit: 'up',
  phone: { on: true, devices: 2, problem: '' },
};
const state = (c: Partial<Connections>, recording = false) =>
  ({
    connections: { ...ALL, ...c },
    recording: recording ? { state: 'recording' } : null,
  }) as AppState;
const word = (link: Link, s?: AppState) => sumUp(link, rowsOf(link, s)).word;

it.each([
  [{}, 'Connected'],
  [{ simulator: 'down', camera: 'unknown' }, 'No simulator'],
  [{ simulator: 'unknown', camera: 'unknown' }, 'Not checked'],
  [{ claude: 'signed-out' }, '1 to check'],
  [{ claude: 'signed-out', phone: { on: false, devices: 0, problem: 'Taken' } }, '2 to check'],
  // Not having these is a choice, not a fault.
  [{ claude: 'missing', camera: 'silent', remoteCockpit: 'down' }, 'Connected'],
] as [Partial<Connections>, string][])('sums up %o', (c, said) => {
  expect(word('open', state(c))).toBe(said);
});

it('always shows how the server is, apart from the simulator', () => {
  expect(serverSign('open')).toEqual({ mark: 'ok', word: 'Server' });
  expect(serverSign('connecting')).toEqual({ mark: 'unknown', word: 'Connecting' });
  expect(serverSign('lost')).toEqual({ mark: 'bad', word: 'Reconnecting' });
});

it('claims nothing about the rest when the server is lost', () => {
  const rows = rowsOf('lost', state({ claude: 'signed-out' }));
  expect(rows.slice(1).every((r) => r.text === 'Not checked')).toBe(true);
  expect(rows[0]).toMatchObject({ mark: 'bad', text: 'Reconnecting' });
  expect(word('lost', state({}))).toBe('Reconnecting');
  expect(word('connecting')).toBe('Connecting');
});

it('says what to do about everything that needs something', () => {
  for (const c of [
    { simulator: 'down' },
    { camera: 'silent' },
    { claude: 'signed-out' },
    { claude: 'missing' },
    { phone: { on: false, devices: 0, problem: 'The port is taken.' } },
  ] as Partial<Connections>[])
    expect(
      rowsOf('open', state(c)).some((r) => r.fix),
      JSON.stringify(c),
    ).toBe(true);
  expect(rowsOf('open', state({})).some((r) => r.fix)).toBe(false);
});

it('takes a simulator that goes away during a recording for a problem', () => {
  expect(word('open', state({ simulator: 'down' }, true))).toBe('1 to check');
});

it('shows Remote Cockpit only when it is set up', () => {
  const ids = (c: Partial<Connections>) => rowsOf('open', state(c)).map((r) => r.id);
  expect(ids({})).toContain('remote-cockpit');
  expect(ids({ remoteCockpit: 'unset' })).not.toContain('remote-cockpit');
});
