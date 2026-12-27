import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Stands in for a connection of node-simconnect: `close` ends its socket, which it then reports. */
class Handle extends EventEmitter {
  closed = 0;
  close() {
    this.closed++;
    this.emit('close');
  }
  requestClientData() {}
  mapClientDataNameToID() {}
  addToClientDataDefinition() {}
  addToDataDefinition() {}
  requestDataOnSimObject() {}
}
const open = vi.hoisted(() => vi.fn());
vi.mock('node-simconnect', () => ({
  default: {
    open,
    Protocol: { KittyHawk: 4 },
    ClientDataPeriod: { ON_SET: 3 },
    ClientDataRequestFlag: { CLIENT_DATA_REQUEST_FLAG_DEFAULT: 0 },
    DataRequestFlag: {},
    SimConnectConstants: {},
    SimConnectDataType: {},
    SimConnectPeriod: {},
  },
}));
const { linkCamera } = await import('./shot-director');
const { isClosing, makeReach, openSim } = await import('./reach');
const { watchSimulator } = await import('./index');

const seen: boolean[] = [];
const onLink = (up: boolean) => {
  seen.push(up);
};
beforeEach(() => {
  vi.useFakeTimers();
  open.mockReset();
  seen.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it('says that the simulator is away, and finds it when it comes', async () => {
  const handle = new Handle();
  open.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ handle });
  const link = linkCamera(() => {}, { onLink });
  await wait(0);
  expect(seen).toEqual([false]);
  expect(link.stop()).toBe(false);
  await wait(5000);
  expect(seen).toEqual([false, true]);
  link.close();
  expect(handle.closed).toBe(1);
  await wait(60_000);
  expect(open).toHaveBeenCalledTimes(2);
  expect(seen).toEqual([false, true]); // closed by us: no news
});

it('lets go of a simulator that quits, and leaves it alone while it closes', async () => {
  const handle = new Handle();
  open.mockResolvedValue({ handle });
  const link = linkCamera(() => {}, { onLink });
  await wait(0);
  handle.emit('quit');
  expect(handle.closed).toBe(1);
  expect(seen).toEqual([true, false]);
  // A new link would not come back to it either.
  expect(isClosing()).toBe(true);
  expect(await makeReach({ folders: [] })()).toBe('absent');
  await wait(29_000);
  expect(open).toHaveBeenCalledTimes(1);
  await wait(1000);
  expect(isClosing()).toBe(false);
  expect(open).toHaveBeenCalledTimes(2);
  // A link that breaks without a word is tried again sooner, and an error is not thrown at anyone.
  handle.emit('error', new Error('EPIPE'));
  await wait(5000);
  expect(open).toHaveBeenCalledTimes(3);
  link.close();
});

it('looks for a simulator that is not running in the cheapest way', async () => {
  vi.useRealTimers();
  const dir = mkdtempSync(join(tmpdir(), 'reach-'));
  const reach = makeReach({ folders: [dir], pipes: dir, pipe: 'sim' });
  expect(await reach(0)).toBe('try'); // once a minute, the whole search
  expect(await reach(5000)).toBe('absent');
  expect(await reach(60_000)).toBe('try');
  writeFileSync(join(dir, 'sim'), '');
  expect(await reach(61_000)).toBe('try');
  const cfg = (text: string) => {
    writeFileSync(join(dir, 'SimConnect.cfg'), text);
  };
  cfg('[SimConnect]\r\nProtocol=IPv4\r\nAddress=192.168.1.5\r\nPort=500\r\n');
  expect(await reach(62_000)).toBe('try');
  // node-simconnect throws on these where nothing can catch it, which would end the app.
  cfg('[SimConnect]\nProtocol=Pipe\nPort=Custom/SimConnect\n');
  expect(await reach(63_000)).toBe('never');
  cfg('nothing useful');
  expect(await reach(64_000)).toBe('never');
  rmSync(dir, { recursive: true });
});

it('connects by the port, and leaves the pipe alone when it can', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'open-'));
  const handle = new Handle();
  const byPort = ['test', 4, { host: '127.0.0.1', port: 500 }];
  const byItself = ['test', 4];
  open.mockResolvedValueOnce({ handle });
  await openSim('test', [dir]);
  expect(open.mock.calls).toEqual([byPort]);
  // A simulator that loads takes the call and says nothing: its pipe would only lose a place.
  open.mockReset().mockRejectedValueOnce(new Error('Open timeout'));
  await expect(openSim('test', [dir])).rejects.toThrow('Open timeout');
  expect(open.mock.calls).toEqual([byPort]);
  // Nobody on the port.
  const refused = Object.assign(new Error(), { code: 'ECONNREFUSED' });
  open.mockReset().mockRejectedValueOnce(refused).mockResolvedValueOnce({ handle });
  await openSim('test', [dir]);
  expect(open.mock.calls).toEqual([byPort, byItself]);
  // The user's own file decides.
  writeFileSync(join(dir, 'SimConnect.cfg'), '');
  open.mockReset().mockResolvedValueOnce({ handle });
  await openSim('test', [dir]);
  expect(open.mock.calls).toEqual([byItself]);
  rmSync(dir, { recursive: true });
});

it("reads the autopilot and the parking brake of FlyByWire's A320 from its own variables", async () => {
  const handle = new Handle();
  open.mockResolvedValue({ handle });
  const got: string[] = [];
  const w = watchSimulator('test', {
    onSample: (s) => got.push(`${s.autopilot ? 'AP' : '-'} ${s.brake ? 'brake' : '-'}`),
    onAircraft: () => {},
    onLink: () => {},
  });
  await wait(0);
  const numbers = (requestID: number, ...v: number[]) => {
    const left = [...v];
    const data = { readFloat64: () => left.shift(), remaining: () => left.length * 8 };
    handle.emit('simObjectData', { requestID, data });
  };
  const text = (requestID: number, t: string) =>
    handle.emit('simObjectData', { requestID, data: { readString256: () => t } });
  // As seen in the simulator: its own autopilot and brake stay at 0.
  const look = () => {
    numbers(1, ...Array<number>(19).fill(0));
  };
  text(2, 'Airbus A320 Neo Air France F-GITK');
  text(4, 'A20N');
  look();
  numbers(3, 0, 0, 1);
  look();
  numbers(3, 0, 1, 0);
  look();
  expect(got).toEqual(['- -', '- brake', 'AP -']);
  w.stop();
});
