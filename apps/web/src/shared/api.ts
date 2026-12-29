import { QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  THE_PC,
  type AppState,
  type FlightProgress,
  type ChatEvent,
  type FlightSummary,
  type FlightView,
  type Job,
  type JobKind,
  type Kit,
} from '@flight-studio/core';
import { follow } from './server-link';

export const queries = new QueryClient({
  defaultOptions: {
    // The server is on this PC: it answers without any network.
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
export const keys = {
  state: ['state'] as const,
  flights: ['flights'] as const,
  usage: ['usage'] as const,
  storage: ['storage'] as const,
  flight: (id: string) => ['flight', id] as const,
  sound: (id: string) => ['flight', id, 'sound'] as const,
  effects: (id: string) => ['flight', id, 'effects'] as const,
  highlight: (id: string) => ['flight', id, 'highlight'] as const,
  shorts: (id: string) => ['flight', id, 'shorts'] as const,
  narration: (id: string) => ['flight', id, 'narration'] as const,
  charts: (id: string) => ['flight', id, 'charts'] as const,
  viewing: (id: string) => ['flight', id, 'charts', 'chartfox'] as const,
  chartFox: ['chartfox'] as const,
  kit: (id: string) => ['flight', id, 'kit'] as const,
  progress: (id: string) => ['flight', id, 'progress'] as const,
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** This device has to be paired first. */
    readonly pair = false,
  ) {
    super(message);
  }
}
export async function call<T>(
  method: string,
  url: string,
  body?: unknown,
  keepalive = false,
): Promise<T> {
  const text = body === undefined ? null : JSON.stringify(body);
  return answer<T>(url, {
    method,
    // A browser refuses more than 64 KB this way, and a letter is up to 3 bytes.
    keepalive: keepalive && (text?.length ?? 0) < 20_000,
    ...(text === null ? {} : { headers: { 'content-type': 'application/json' }, body: text }),
  });
}
/** Sends a file as it is. */
export const sendFile = (url: string, file: File): Promise<unknown> =>
  answer(url, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  });
async function answer<T>(url: string, init: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    throw new ApiError(
      0,
      'Flight-Studio is not answering. Start it again from its shortcut; a running recording is safe.',
    );
  }
  const data = (await r.json().catch(() => null)) as
    (T & { error?: string; pair?: boolean }) | null;
  if (!r.ok)
    throw new ApiError(
      r.status,
      data?.error ??
        (r.status === 401
          ? 'Start Flight-Studio from its shortcut to sign in.'
          : `The server answered ${r.status}.`),
      data?.pair,
    );
  return data as T;
}
/** Whether an error takes the page's place. A lost server doesn't: what was read before stays on screen. */
export const blocks = (error: unknown, data: unknown): boolean =>
  Boolean(error) && !(data && error instanceof ApiError && error.status === 0);
export const post = <T>(url: string, body: unknown = {}): Promise<T> => call<T>('POST', url, body);
export const flightUrl = (id: string) => `/api/flights/${encodeURIComponent(id)}`;
/** The address of a file of a flight. `v` changes with the file, so a new render is never the old one. */
export const media = (id: string, path: string, v?: number | string) =>
  `/media/${encodeURIComponent(id)}/${path.split('/').map(encodeURIComponent).join('/')}${v === undefined ? '' : `?v=${v}`}`;
/** The address that saves the file instead of showing it. */
export const saved = (id: string, path: string, v?: number | string) =>
  `${media(id, path, v)}${v === undefined ? '?' : '&'}download`;

/** How far the PC's clock is ahead of this device's: the two are seldom set alike. */
let ahead = 0;
async function getState(): Promise<AppState> {
  const s = await call<AppState>('GET', '/api/state');
  ahead = s.onPc ? 0 : s.now - Date.now();
  return s;
}
export const useAppState = () => useQuery({ queryKey: keys.state, queryFn: getState });
/** Whether this page is on the PC itself. A paired device can't open the PC's folders. */
export const useOnPc = () => useAppState().data?.onPc ?? true;
export const useFlights = () =>
  useQuery({ queryKey: keys.flights, queryFn: () => call<FlightSummary[]>('GET', '/api/flights') });
/** The large picture of a flight. The number changes with the picture, so a new one is loaded. */
export const coverUrl = (f: Pick<FlightSummary, 'id' | 'cover'>) =>
  `${flightUrl(f.id)}/cover?v=${f.cover ?? 0}`;
export const useFlight = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.flight(id),
    queryFn: () => call<FlightView>('GET', flightUrl(id)),
    enabled,
  });
export const useKit = (id: string) =>
  useQuery({ queryKey: keys.kit(id), queryFn: () => call<Kit>('GET', `${flightUrl(id)}/kit`) });

/** How far each video of a flight is. */
export const useProgress = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.progress(id),
    queryFn: () => call<FlightProgress>('GET', `${flightUrl(id)}/progress`),
    enabled,
  });

/** The newest job of a flight: of one kind, or any but talk, which has its own window. */
export function useJob(id: string, kind?: JobKind): Job | null {
  return (
    useAppState().data?.jobs.findLast(
      (j) => j.flight === id && (kind ? j.kind === kind : j.kind !== 'chat' && j.kind !== 'pages'),
    ) ?? null
  );
}
export const isOn = (j: Job | null): boolean =>
  j !== null && (j.state === 'running' || j.state === 'waiting');
export const useDo = (id: string) =>
  useMutation({
    mutationFn: ({
      kind,
      text = '',
      format,
      film,
      add,
    }: {
      kind: JobKind;
      text?: string;
      format?: string | null;
      film?: boolean;
      add?: boolean;
    }) =>
      post<Job>(`${flightUrl(id)}/do/${kind}`, {
        text,
        ...(format === undefined ? {} : { format }),
        ...(film ? { film } : {}),
        ...(add ? { add } : {}),
      }),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });

/** Opened: what was made while nobody looked is not new any more. */
export function useSeen({ id, fresh }: { id: string; fresh: boolean }, shown: boolean): void {
  useEffect(() => {
    if (fresh && shown) void post(`${flightUrl(id)}/seen`).catch(() => {});
  }, [id, fresh, shown]);
}

/** The PC's time, for counters. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now() + ahead);
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now() + ahead);
    }, 500);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}

/** Follows the server's changes: `state`, or a flight's id when one of its jobs starts or ends. */
export function useEvents(onChat?: (e: ChatEvent) => void): void {
  useEffect(() => {
    const all = () => {
      void queries.invalidateQueries();
    };
    return follow('/api/events', {
      open: all,
      refused: all,
      chat: onChat,
      topic: (topic) => {
        // Something was set up, or not: every page may have been waiting for it.
        if (topic === THE_PC) {
          all();
          return;
        }
        if (topic === 'state') {
          void queries.invalidateQueries({ queryKey: keys.state });
          void queries.invalidateQueries({ queryKey: keys.chartFox });
          return;
        }
        void queries.invalidateQueries({ queryKey: keys.flight(topic) });
        void queries.invalidateQueries({ queryKey: keys.flights });
        void queries.invalidateQueries({ queryKey: keys.usage });
        void queries.invalidateQueries({ queryKey: keys.storage });
      },
    });
  }, [onChat]);
}
