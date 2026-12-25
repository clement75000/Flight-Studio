import nodeSimConnect from 'node-simconnect';
import type { Sample } from '@flight-studio/core';

// node-simconnect is CommonJS: its names come from the default import.
const { open, Protocol, SimConnectConstants, SimConnectDataType, SimConnectPeriod } =
  nodeSimConnect;

export interface SimListener {
  readonly onSample: (s: Sample) => void;
  readonly onAircraft: (title: string) => void;
  /** True when the simulator answers, false when it is gone. */
  readonly onLink: (up: boolean) => void;
}

const VARS: readonly (readonly [string, string])[] = [
  ['PLANE LATITUDE', 'degrees'],
  ['PLANE LONGITUDE', 'degrees'],
  ['PLANE ALTITUDE', 'feet'],
  ['PLANE ALT ABOVE GROUND', 'feet'],
  ['AIRSPEED INDICATED', 'knots'],
  ['GROUND VELOCITY', 'knots'],
  ['VERTICAL SPEED', 'feet per minute'],
  ['PLANE HEADING DEGREES TRUE', 'degrees'],
  ['PLANE PITCH DEGREES', 'degrees'],
  ['PLANE BANK DEGREES', 'degrees'],
  ['SIM ON GROUND', 'bool'],
  ['BRAKE PARKING POSITION', 'bool'],
  ['GENERAL ENG COMBUSTION:1', 'bool'],
  ['GENERAL ENG COMBUSTION:2', 'bool'],
  ['GENERAL ENG COMBUSTION:3', 'bool'],
  ['GENERAL ENG COMBUSTION:4', 'bool'],
  ['AUTOPILOT MASTER', 'bool'],
  ['GEAR HANDLE POSITION', 'bool'],
  ['FLAPS HANDLE INDEX', 'number'],
];
const TELEMETRY = 1;
const TITLE = 2;
const RETRY_MS = 5000;

/** The order of VARS, as a sample. SimConnect's pitch and bank are positive down and left: turned round. */
export function toSample(v: readonly number[], at: number): Sample {
  const n = (i: number) => v[i] ?? 0;
  const on = (i: number) => n(i) > 0.5;
  return {
    at,
    lat: n(0),
    lon: n(1),
    alt: n(2),
    agl: n(3),
    ias: n(4),
    gs: n(5),
    vs: n(6),
    heading: n(7),
    pitch: -n(8),
    bank: -n(9),
    onGround: on(10),
    brake: on(11),
    engines: [12, 13, 14, 15].filter(on).length,
    autopilot: on(16),
    gear: on(17),
    flaps: n(18),
  };
}

/** Reads the aircraft once a second, and keeps trying while the simulator is away. Only ever reads. */
export function watchSimulator(name: string, l: SimListener): { stop: () => void } {
  let stopped = false;
  let close = () => {};
  let timer: NodeJS.Timeout | undefined;
  const again = () => {
    if (!stopped) timer = setTimeout(() => void connect(), RETRY_MS);
  };
  const connect = async () => {
    try {
      const { handle } = await open(name, Protocol.KittyHawk);
      let up = true;
      const gone = () => {
        if (up) {
          up = false;
          l.onLink(false);
          again();
        }
      };
      close = () => {
        up = false;
        handle.close();
      };
      if (stopped) {
        close();
        return;
      }
      handle.on('quit', gone);
      handle.on('close', gone);
      handle.on('error', gone);
      for (const [variable, unit] of VARS)
        handle.addToDataDefinition(TELEMETRY, variable, unit, SimConnectDataType.FLOAT64);
      handle.addToDataDefinition(TITLE, 'TITLE', null, SimConnectDataType.STRING256);
      handle.on('simObjectData', (r) => {
        if (r.requestID === TELEMETRY)
          l.onSample(
            toSample(
              VARS.map(() => r.data.readFloat64()),
              Date.now(),
            ),
          );
        else if (r.requestID === TITLE) l.onAircraft(r.data.readString256());
      });
      handle.requestDataOnSimObject(
        TELEMETRY,
        TELEMETRY,
        SimConnectConstants.OBJECT_ID_USER,
        SimConnectPeriod.SECOND,
      );
      handle.requestDataOnSimObject(
        TITLE,
        TITLE,
        SimConnectConstants.OBJECT_ID_USER,
        SimConnectPeriod.ONCE,
      );
      l.onLink(true);
    } catch {
      again(); // not running yet
    }
  };
  void connect();
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      close();
    },
  };
}

/** Is a simulator answering right now? */
export async function simulatorAnswers(timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    const w = watchSimulator('Flight-Studio check', {
      onSample: () => {},
      onAircraft: () => {},
      onLink: (up) => {
        done(up);
      },
    });
    const t = setTimeout(() => {
      done(false);
    }, timeoutMs);
    function done(up: boolean) {
      clearTimeout(t);
      setTimeout(() => {
        w.stop();
      }, 0);
      resolve(up);
    }
  });
}

/** Plays a made-up flight, for development and tests. */
export function mockSimulator(samples: readonly Sample[], l: SimListener): { stop: () => void } {
  let i = 0;
  l.onLink(true);
  l.onAircraft('Practice aircraft');
  const timer = setInterval(() => {
    const s = samples[i++ % samples.length];
    if (s) l.onSample({ ...s, at: Date.now() });
  }, 100);
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
