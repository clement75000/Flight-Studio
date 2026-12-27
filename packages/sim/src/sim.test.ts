import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { autopilotOn, brakeSet, commandText, readMoves, textOf, toSample } from './index';

it('reads the variables in order, with nose up and right bank positive', () => {
  expect(
    toSample([1, 2, 3000, 2500, 140, 150, -200, 90, -5, 20, 0, 1, 1, 1, 0, 0, 1, 0, 2], 7),
  ).toEqual({
    at: 7,
    lat: 1,
    lon: 2,
    alt: 3000,
    agl: 2500,
    ias: 140,
    gs: 150,
    vs: -200,
    heading: 90,
    pitch: 5,
    bank: -20,
    onGround: false,
    brake: true,
    engines: 2,
    autopilot: true,
    gear: false,
    flaps: 2,
  });
});

it.each([
  ['Airbus A320 Neo Air France F-GITK A20N', true, null, false], // the simulator's own flag is not to be trusted
  ['Airbus A320 Neo Air France F-GITK A20N', false, true, true],
  ['Airbus A320 Neo Air France F-GITK A20N', true, false, false],
  ['Boeing 747-8i B748', true, false, true],
  ['Boeing 747-8i B748', false, null, false],
  ['Boeing 747-8i B748', false, true, false], // left on by the A320 flown before it
  ['', true, null, false], // not known yet
])('reads the autopilot of %s', (name, master, fbw, on) => {
  expect(autopilotOn({ name, master, fbw })).toBe(on);
});

it.each([
  ['Airbus A320 Neo Air France F-GITK A20N', false, true, true], // FlyByWire's: the simulator's own stays at 0
  ['Airbus A320 Neo Air France F-GITK A20N', false, false, false],
  ['Airbus A320 Neo Asobo A20N', true, false, true], // the default one has only the simulator's
  ['Airbus A320 Neo Asobo A20N', true, null, true],
  ['Boeing 747-8i B748', true, false, true],
  ['Boeing 747-8i B748', false, true, false], // left set by the A320 flown before it
  ['', false, true, false], // not known yet
])('reads the parking brake of %s', (name, own, fbw, set) => {
  expect(brakeSet({ name, own, fbw })).toBe(set);
});

it('reads camera moves from packs, and leaves out what cannot be played', () => {
  const dir = mkdtempSync(join(tmpdir(), 'moves-'));
  const take = (id: string, more: object = {}) => ({
    format: 'shot-director/take',
    version: 6,
    id,
    title: `Move ${id}`,
    when: { onGround: false },
    fit: {},
    shots: [
      { kind: 'orbit', durationSec: 8 },
      { kind: 'orbit', durationSec: 6 },
    ],
    ...more,
  });
  mkdirSync(join(dir, 'a'));
  writeFileSync(
    join(dir, 'a', 'built-in.sdpack'),
    JSON.stringify({
      takes: [
        take('one'),
        take('Bad id'),
        take('seats', { shots: [{ kind: 'view', durationSec: 5 }] }), // its views are chosen by the panel
        take('huge', { note: 'x'.repeat(9000) }),
      ],
    }),
  );
  writeFileSync(
    join(dir, 'a', 'more.sdpack'),
    JSON.stringify({ takes: [take('one'), take('two')] }),
  );
  writeFileSync(join(dir, 'a', 'broken.sdpack'), '{');
  const found = readMoves([join(dir, 'a'), join(dir, 'none')]);
  expect([...found.keys()]).toEqual(['one', 'two']);
  expect(found.get('one')?.move).toMatchObject({
    seconds: 14,
    tags: [],
    when: { onGround: false },
  });
  rmSync(dir, { recursive: true });
});

it('writes a command that fills its area and reads one that ends at its first zero', () => {
  const b = commandText(7, { op: 'stop' });
  expect(b.length).toBe(8192);
  expect(JSON.parse(textOf(b))).toEqual({ v: 1, id: 7, op: 'stop' });
  expect(() => commandText(8, { op: 'play', take: 'x'.repeat(8192) })).toThrow(/too long/);
});
