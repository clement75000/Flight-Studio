import nodeSimConnect from 'node-simconnect';

const { open, Protocol, ClientDataPeriod, ClientDataRequestFlag } = nodeSimConnect;

// Shot Director's client data areas: JSON text, ended by a zero (its docs/architecture.md, protocol 1).
const AREA = 8192;
const COMMAND = 1;
const STATUS = 2;
const WHOLE = 10;
const REQUEST = 3;
const RETRY_MS = 5000;

/** A command as the area holds it. Refuses one that would be cut off. */
export function commandText(id: number, command: object): Buffer {
  const text = Buffer.from(JSON.stringify({ v: 1, id, ...command }));
  if (text.length >= AREA) throw new Error('This camera move is too long to be sent.');
  const out = Buffer.alloc(AREA);
  text.copy(out);
  return out;
}
export const textOf = (b: Buffer): string => {
  const end = b.indexOf(0);
  return b.toString('utf8', 0, end < 0 ? b.length : end);
};

export interface CameraLink {
  /** Both say false when Shot Director can't be reached. */
  readonly play: (take: unknown) => boolean;
  readonly stop: () => boolean;
  readonly close: () => void;
}

/** Talks to Shot Director inside the simulator, and keeps trying while it is away. */
export function linkCamera(onStatus: (status: unknown) => void): CameraLink {
  let send: ((command: object) => boolean) | null = null;
  let shut = () => {};
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let id = Date.now() % 1_000_000;
  const again = () => {
    if (!closed) timer = setTimeout(() => void connect(), RETRY_MS);
  };
  const connect = async () => {
    try {
      const { handle } = await open('Flight-Studio director', Protocol.KittyHawk);
      let heard = 0;
      const ask = () =>
        handle.requestClientData(
          STATUS,
          REQUEST,
          WHOLE,
          ClientDataPeriod.ON_SET,
          ClientDataRequestFlag.CLIENT_DATA_REQUEST_FLAG_DEFAULT,
        );
      // Asked before the add-on made its area, the request is lost: ask again until it speaks.
      const nag = setInterval(() => {
        if (Date.now() - heard > RETRY_MS) ask();
      }, RETRY_MS);
      let up = true;
      const gone = () => {
        if (!up) return;
        up = false;
        clearInterval(nag);
        send = null;
        again();
      };
      shut = () => {
        up = false;
        clearInterval(nag);
        send = null;
        handle.close();
      };
      if (closed) {
        shut();
        return;
      }
      handle.on('quit', gone);
      handle.on('close', gone);
      handle.on('error', gone);
      handle.on('clientData', (r) => {
        if (r.requestID !== REQUEST) return;
        heard = Date.now();
        try {
          onStatus(JSON.parse(textOf(r.data.readBytes(r.data.remaining()))));
        } catch {
          /* half written: the next one comes within a second */
        }
      });
      handle.mapClientDataNameToID('ShotDirector.Command', COMMAND);
      handle.mapClientDataNameToID('ShotDirector.Status', STATUS);
      handle.addToClientDataDefinition(WHOLE, 0, AREA);
      ask();
      send = (command) => {
        handle.setClientData(COMMAND, WHOLE, 0, 0, AREA, commandText(++id, command));
        return true;
      };
    } catch {
      again(); // not running yet
    }
  };
  void connect();
  return {
    play: (take) => send?.({ op: 'play', take }) ?? false,
    stop: () => send?.({ op: 'stop' }) ?? false,
    close: () => {
      closed = true;
      clearTimeout(timer);
      shut();
    },
  };
}

/** A pretend Shot Director, for development and tests. Its shots last `scale` of their length. */
export function mockCamera(onStatus: (status: unknown) => void, scale = 0.2): CameraLink {
  let playing: { takeId: string; title: string; from: number; durationSec: number } | null = null;
  let last: { seq: number; takeId: string; reason: string } | null = null;
  const end = (reason: string) => {
    if (playing) last = { seq: (last?.seq ?? 0) + 1, takeId: playing.takeId, reason };
    playing = null;
  };
  const tell = () => {
    const elapsedSec = playing ? (Date.now() - playing.from) / 1000 : 0;
    if (playing && elapsedSec >= playing.durationSec) end('finished');
    onStatus({
      v: 1,
      aircraft: { model: 'A20N', wingspanM: 35.8 },
      camera: { state: 2, view: 'pilot', index: 1 },
      playing: playing && { ...playing, elapsedSec },
      last,
    });
  };
  const timer = setInterval(tell, 200);
  return {
    play: (take) => {
      const t = take as { id: string; title: string; shots: { durationSec: number }[] };
      const durationSec = t.shots.reduce((a, s) => a + s.durationSec, 0) * scale;
      playing = { takeId: t.id, title: t.title, from: Date.now(), durationSec };
      return true;
    },
    stop: () => {
      end('stopped');
      return true;
    },
    close: () => {
      clearInterval(timer);
    },
  };
}
