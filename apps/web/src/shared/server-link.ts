import { create } from 'zustand';
import { PING, type ChatEvent } from '@flight-studio/core';

/** The page's own link to Flight-Studio on the PC. `connecting` only until the first answer. */
export const useServerLink = create<{ state: 'connecting' | 'open' | 'lost' }>(() => ({
  state: 'connecting',
}));

const RETRY_MS = 1500;
/** The server speaks every 10 seconds: a phone that left the network is never told, it only hears nothing. */
export const SILENT_MS = 25_000;

/**
 * Follows the server's event stream, and comes back by itself however the link was lost.
 * `refused`: the server answers, but not to this page any more.
 */
export function follow(
  url: string,
  on: {
    open: () => void;
    topic: (t: string) => void;
    refused: () => void;
    chat?: ((e: ChatEvent) => void) | undefined;
  },
): () => void {
  let source: EventSource | null = null;
  let heard = Date.now();
  let told = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const lose = () => {
    source?.close();
    source = null;
    useServerLink.setState({ state: 'lost' });
    clearTimeout(retry);
    retry = setTimeout(start, RETRY_MS);
  };
  function start() {
    heard = Date.now();
    const s = new EventSource(url);
    source = s;
    s.onopen = () => {
      heard = Date.now();
      told = false;
      useServerLink.setState({ state: 'open' });
      on.open();
    };
    s.onmessage = (e: MessageEvent<string>) => {
      heard = Date.now();
      const topic = JSON.parse(e.data) as string;
      if (topic !== PING) on.topic(topic);
    };
    s.addEventListener('chat', (e: MessageEvent<string>) => {
      heard = Date.now();
      on.chat?.(JSON.parse(e.data) as ChatEvent);
    });
    s.onerror = () => {
      const refused = s.readyState === EventSource.CLOSED && !told;
      lose();
      if (!refused) return;
      told = true;
      on.refused();
    };
  }
  start();
  const watch = setInterval(() => {
    if (source && Date.now() - heard > SILENT_MS) lose();
  }, 5000);
  return () => {
    clearInterval(watch);
    clearTimeout(retry);
    source?.close();
    source = null;
    useServerLink.setState({ state: 'connecting' });
  };
}
