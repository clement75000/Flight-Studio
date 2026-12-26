import type { AppState } from '@flight-studio/core';

export type Link = 'connecting' | 'open' | 'lost';
/** `ok` works, `off` isn't there and needn't be, `bad` needs something from you, `unknown` was not looked at. */
export type Mark = 'ok' | 'off' | 'bad' | 'unknown';
export interface Row {
  readonly id: string;
  readonly name: string;
  readonly mark: Mark;
  readonly text: string;
  readonly fix?: string;
}
type Said = Omit<Row, 'id' | 'name'>;
const NOT_CHECKED: Said = { mark: 'unknown', text: 'Not checked' };

const SERVER: Record<Link, Said> = {
  open: { mark: 'ok', text: 'Connected' },
  connecting: { mark: 'unknown', text: 'Connecting' },
  lost: {
    mark: 'bad',
    text: 'Reconnecting',
    fix: 'This page tries again by itself. If it lasts, start Flight-Studio from its shortcut. A running recording is safe.',
  },
};

function simulator(s: AppState, recording: boolean): Said {
  switch (s.connections.simulator) {
    case 'up':
      return { mark: 'ok', text: 'Connected' };
    case 'down':
      return recording
        ? {
            mark: 'bad',
            text: 'Not answering',
            fix: 'The recording goes on without flight data. If the simulator was closed, stop the recording.',
          }
        : {
            mark: 'off',
            text: 'Not running',
            fix: 'Only needed to record. Start Microsoft Flight Simulator, and it connects by itself.',
          };
    case 'unknown':
      return NOT_CHECKED;
  }
}
function shotDirector(s: AppState): Said {
  switch (s.connections.camera) {
    case 'up':
      return { mark: 'ok', text: 'Connected' };
    case 'silent':
      return {
        mark: 'off',
        text: 'Not answering',
        fix: 'Load a flight. If it stays so, check that the add-on is in the simulator’s Community folder.',
      };
    case 'unknown':
      return s.connections.simulator === 'down'
        ? { mark: 'off', text: 'Waits for the simulator' }
        : NOT_CHECKED;
  }
}
function claude(s: AppState): Said {
  switch (s.connections.claude) {
    case 'signed-in':
      return { mark: 'ok', text: 'Signed in' };
    case 'signed-out':
      return {
        mark: 'bad',
        text: 'Not signed in',
        fix: 'Open Claude Code and sign in with /login.',
      };
    case 'missing':
      return {
        mark: 'off',
        text: 'Not found',
        fix: 'Install Claude Code or its VS Code extension, and sign in. Recording and editing by hand work without it.',
      };
    case 'unknown':
      return { mark: 'unknown', text: 'Found, sign-in not checked' };
  }
}
function remoteCockpit(s: AppState): Said | null {
  switch (s.connections.remoteCockpit) {
    case 'up':
      return { mark: 'ok', text: 'Running' };
    case 'down':
      return { mark: 'off', text: 'Not running', fix: 'Start it only if you want to film it too.' };
    case 'unknown':
      return NOT_CHECKED;
    case 'unset':
      return null;
  }
}
function phone(s: AppState): Said {
  const { on, devices, problem } = s.connections.phone;
  if (problem) return { mark: 'bad', text: 'Not working', fix: problem };
  if (!on) return { mark: 'off', text: 'Off' };
  const paired =
    devices === 0
      ? 'no paired device'
      : devices === 1
        ? '1 paired device'
        : `${devices} paired devices`;
  return {
    mark: 'ok',
    text: `On, ${paired}`,
    ...(devices === 0 ? { fix: 'Show a code in Settings to pair one.' } : {}),
  };
}

/** Every connection, its state, and what to do. Without the server nothing else is known. */
export function rowsOf(link: Link, s: AppState | undefined): Row[] {
  const known = link === 'open' && s ? s : null;
  const recording = ['starting', 'recording'].includes(s?.recording?.state ?? '');
  const of = (f: (s: AppState) => Said): Said => (known ? f(known) : NOT_CHECKED);
  const cockpit =
    s && s.connections.remoteCockpit !== 'unset'
      ? of((x) => remoteCockpit(x) ?? NOT_CHECKED)
      : null;
  return [
    { id: 'server', name: 'Flight-Studio server', ...SERVER[link] },
    { id: 'simulator', name: 'Simulator', ...of((x) => simulator(x, recording)) },
    { id: 'camera', name: 'Shot Director', ...of(shotDirector) },
    { id: 'claude', name: 'Claude Code', ...of(claude) },
    ...(cockpit ? [{ id: 'remote-cockpit', name: 'Remote Cockpit', ...cockpit }] : []),
    { id: 'phone', name: 'Phone or tablet', ...of(phone) },
  ];
}

/** The server's own sign in the bar, there whatever the rest does. */
export const serverSign = (link: Link): { mark: Mark; word: string } => ({
  mark: SERVER[link].mark,
  word: link === 'open' ? 'Server' : SERVER[link].text,
});

/** The state of it all in a word or two, for the button. */
export function sumUp(link: Link, rows: readonly Row[]): { mark: Mark; word: string } {
  if (link === 'lost') return { mark: 'bad', word: 'Reconnecting' };
  if (link === 'connecting') return { mark: 'unknown', word: 'Connecting' };
  const bad = rows.filter((r) => r.mark === 'bad').length;
  if (bad) return { mark: 'bad', word: `${bad} to check` };
  const mark = rows.find((r) => r.id === 'simulator')?.mark ?? 'unknown';
  if (mark === 'ok') return { mark, word: 'Connected' };
  return mark === 'off' ? { mark, word: 'No simulator' } : { mark: 'unknown', word: 'Not checked' };
}
