import nodeSimConnect from 'node-simconnect';
import type { Sample } from '@flight-studio/core';
import { AFTER_QUIT_MS, isClosing, RETRY_MS, sawQuit } from './reach';

export * from './shot-director';
export * from './moves';

// node-simconnect is CommonJS: its names come from the default import.
const {
  DataRequestFlag,
  open,
  Protocol,
  SimConnectConstants,
  SimConnectDataType,
  SimConnectPeriod,
} = nodeSimConnect;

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
const FBW = 3;
const MODEL = 4;
/** FlyByWire's aircraft have an autopilot and a parking brake of their own: the simulator's `AUTOPILOT MASTER` and
 * `BRAKE PARKING POSITION` say nothing about them. The brake comes last. */
const FBW_VARS = [
  'L:A32NX_AUTOPILOT_1_ACTIVE',
  'L:A32NX_AUTOPILOT_2_ACTIVE',
  'L:A32NX_PARK_BRAKE_LEVER_POS',
];
/** By type, not by name: a livery's title seldom says FlyByWire. The default A320neo is caught too, and then
 * reads as flown by hand, which only makes Auto wait. */
const MAYBE_FBW = /A32NX|A380|A320|A20N|A388|FlyByWire|FBW/i;

/** Whether an autopilot flies, as far as it can be known: when in doubt, no. */
export function autopilotOn(o: { name: string; master: boolean; fbw: boolean | null }): boolean {
  // The variables outlive the aircraft: after a change to another one, they still tell of the last.
  return MAYBE_FBW.test(o.name) ? o.fbw === true : o.name !== '' && o.master;
}

/** Whether the parking brake is set. The default A320neo has only the simulator's own, FlyByWire's leaves that at 0:
 * on an aircraft that may be either, one of the two is enough. */
export const brakeSet = (o: { name: string; own: boolean; fbw: boolean | null }): boolean =>
  o.own || (MAYBE_FBW.test(o.name) && o.fbw === true);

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
  const again = (ms = RETRY_MS) => {
    if (!stopped) timer = setTimeout(() => void connect(), ms);
  };
  const connect = async () => {
    try {
      const { handle } = await open(name, Protocol.KittyHawk);
      let up = true;
      const gone = (ms?: number) => {
        if (up) {
          up = false;
          l.onLink(false);
          again(ms);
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
      // It is closing: let go at once, and don't come back while it does.
      handle.on('quit', () => {
        sawQuit();
        gone(AFTER_QUIT_MS);
        handle.close();
      });
      handle.on('close', () => {
        gone();
      });
      handle.on('error', () => {
        gone();
      });
      for (const [variable, unit] of VARS)
        handle.addToDataDefinition(TELEMETRY, variable, unit, SimConnectDataType.FLOAT64);
      handle.addToDataDefinition(TITLE, 'TITLE', null, SimConnectDataType.STRING256);
      handle.addToDataDefinition(MODEL, 'ATC MODEL', null, SimConnectDataType.STRING256);
      // On their own: a variable the simulator refuses must not shift the others.
      for (const v of FBW_VARS)
        handle.addToDataDefinition(FBW, v, 'number', SimConnectDataType.FLOAT64);
      const plane = {
        title: '',
        model: '',
        fbw: null as { autopilot: boolean; brake: boolean } | null,
      };
      handle.on('simObjectData', (r) => {
        if (r.requestID === TELEMETRY) {
          const s = toSample(
            VARS.map(() => r.data.readFloat64()),
            Date.now(),
          );
          const name = plane.title && `${plane.title} ${plane.model}`;
          l.onSample({
            ...s,
            autopilot: autopilotOn({
              name,
              master: s.autopilot,
              fbw: plane.fbw?.autopilot ?? null,
            }),
            brake: brakeSet({ name, own: s.brake, fbw: plane.fbw?.brake ?? null }),
          });
        } else if (r.requestID === FBW) {
          if (r.data.remaining() >= 8 * FBW_VARS.length) {
            const [ap1, ap2, brake] = FBW_VARS.map(() => r.data.readFloat64() > 0.5);
            plane.fbw = { autopilot: ap1 === true || ap2 === true, brake: brake === true };
          }
        } else if (r.requestID === MODEL) plane.model = r.data.readString256();
        else if (r.requestID === TITLE) {
          plane.title = r.data.readString256();
          l.onAircraft(plane.title);
        }
      });
      handle.requestDataOnSimObject(
        TELEMETRY,
        TELEMETRY,
        SimConnectConstants.OBJECT_ID_USER,
        SimConnectPeriod.SECOND,
      );
      for (const id of [MODEL, TITLE])
        handle.requestDataOnSimObject(
          id,
          id,
          SimConnectConstants.OBJECT_ID_USER,
          SimConnectPeriod.SECOND, // the aircraft may be changed
          DataRequestFlag.DATA_REQUEST_FLAG_CHANGED,
        );
      handle.requestDataOnSimObject(
        FBW,
        FBW,
        SimConnectConstants.OBJECT_ID_USER,
        SimConnectPeriod.SECOND,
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
  if (isClosing()) return false;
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
