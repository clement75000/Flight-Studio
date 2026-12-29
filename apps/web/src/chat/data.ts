import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import {
  follow,
  type ChatEvent,
  type ChatSummary,
  type ChatView,
  type Job,
  type Looking,
  type Permit,
} from '@flight-studio/core';
import { useEditor } from '../flight/editor';
import { call, flightUrl, isOn, keys, post, queries, useAppState } from '../shared/api';
import { NEXT } from './names';

/** The flight the page is about; null on pages about none. */
export function useCurrentFlight(): string | null {
  const { pathname } = useLocation();
  const recording = useAppState().data?.recording;
  const id = /^\/flight\/([^/]+)/.exec(pathname)?.[1];
  if (id) return decodeURIComponent(id);
  if (!pathname.startsWith('/record')) return null;
  const on = recording && ['starting', 'recording', 'finishing'].includes(recording.state);
  return on && !recording.test ? recording.flight : NEXT;
}

/** Which film beside the film the page is about: what "it" means in a message written there. */
export function useLooking(): Looking | null {
  const { pathname, search } = useLocation();
  if (!/^\/flight\/[^/]+\/shorts\/?$/.test(pathname)) return null;
  return new URLSearchParams(search).get('part') === 'highlight' ? 'highlight' : 'shorts';
}

// Under the flight's own key: when one of its jobs starts or ends, these are read again with it.
const listKey = (flight: string) => [...keys.flight(flight), 'chats'] as const;
const chatKey = (flight: string, id: string) => [...listKey(flight), id] as const;
const url = (flight: string, id = '') => `${flightUrl(flight)}/chats${id && `/${id}`}`;

/** Conversations being read, and what happened in them meanwhile. */
const reading = new Map<string, ChatEvent[]>();
async function read(flight: string, id: string): Promise<ChatView> {
  const missed: ChatEvent[] = [];
  reading.set(id, missed);
  try {
    const v = await call<ChatView>('GET', url(flight, id));
    return missed.reduce((now, e) => follow(now, e) ?? now, v);
  } finally {
    if (reading.get(id) === missed) reading.delete(id);
  }
}
/** Something happened in a conversation. Only those on this page are followed. */
export function hear(e: ChatEvent): void {
  reading.get(e.id)?.push(e);
  const queryKey = chatKey(e.flight, e.id);
  const v = queries.getQueryData<ChatView>(queryKey);
  if (!v) return;
  const next = follow(v, e);
  if (next) queries.setQueryData(queryKey, next);
  else void queries.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false });
}

export const useChats = (flight: string) =>
  useQuery({
    queryKey: listKey(flight),
    queryFn: () => call<ChatSummary[]>('GET', url(flight)),
  });
export const useChat = (flight: string, id: string) =>
  useQuery({ queryKey: chatKey(flight, id), queryFn: () => read(flight, id) });
export const requestText = (flight: string, id: string, n: number) =>
  call<{ text: string }>('GET', `${url(flight, id)}/request/${n}`).then((r) => r.text);

/** The job a conversation has at work or in the queue. */
export function useChatJob(id: string): Job | null {
  return useAppState().data?.jobs.findLast((j) => j.chat === id && isOn(j)) ?? null;
}

/** Whether Claude waits for a yes or a no in this flight's conversations. */
export const useAsks = (flight: string): boolean => useAppState().data?.asks?.flight === flight;
/** The answer to it. */
export const usePermit = (flight: string, id: string) =>
  useMutation({
    mutationFn: (o: { question: string; how: Permit }) => post(`${url(flight, id)}/permit`, o),
    // Answered from another page meanwhile, perhaps.
    onError: () => queries.invalidateQueries({ queryKey: chatKey(flight, id), exact: true }),
  });

const settled = (flight: string) => async () => {
  await queries.invalidateQueries({ queryKey: keys.state });
  await queries.invalidateQueries({ queryKey: listKey(flight) });
};
/** Claude is told about the cut as it is on screen, so changes not saved yet are saved first. */
async function saved(flight: string): Promise<void> {
  if (!(await useEditor.getState().flush({ id: flight })))
    throw new Error('Your last change to the cut is not saved. Save it, then send again.');
}
export function useReply(flight: string, id: string) {
  const looking = useLooking();
  return useMutation({
    mutationFn: async (o: { text: string; fresh: boolean }) => {
      await saved(flight);
      return post<Job>(`${url(flight, id)}/reply`, { ...o, looking });
    },
    onSettled: settled(flight),
  });
}
/** Begins a conversation: a note about the cut, a look by the critic, or a question where there is no cut. */
export function useBegin(flight: string) {
  const looking = useLooking();
  return useMutation({
    mutationFn: async (o: { kind: 'note' | 'critic' | 'question' | 'style'; text?: string }) => {
      await saved(flight);
      const text = o.text ?? '';
      return o.kind === 'question'
        ? post<Job>(url(flight), { text, looking })
        : post<Job>(`${flightUrl(flight)}/do/${o.kind}`, { text, looking });
    },
    onSettled: settled(flight),
  });
}
