import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { follow, SILENT_MS, useServerLink } from './server-link';

class Source {
  static readonly CLOSED = 2;
  static all: Source[] = [];
  readyState = 0;
  onopen = () => {};
  onerror = () => {};
  onmessage = (_e: { data: string }) => {};
  chat = (_e: { data: string }) => {};
  addEventListener(_name: 'chat', f: (e: { data: string }) => void) {
    this.chat = f;
  }
  constructor() {
    Source.all.push(this);
  }
  close() {
    this.readyState = 2;
  }
}
const last = () => Source.all.at(-1)!;
const state = () => useServerLink.getState().state;
const on = { open: vi.fn(), topic: vi.fn(), refused: vi.fn(), chat: vi.fn() };
let end = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
  Source.all = [];
  vi.clearAllMocks();
  end = follow('/api/events', on);
});
afterEach(() => {
  end();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('comes back by itself, and asks for everything again', () => {
  expect(state()).toBe('connecting');
  last().onopen();
  expect(state()).toBe('open');
  last().onerror();
  expect(state()).toBe('lost');
  vi.advanceTimersByTime(1500);
  expect(Source.all).toHaveLength(2);
  last().onopen();
  expect(state()).toBe('open');
  expect(on.open).toHaveBeenCalledTimes(2);
  expect(on.refused).not.toHaveBeenCalled();
});

it('passes on what is said in a chat, which is a sign of life too', () => {
  last().onopen();
  vi.advanceTimersByTime(SILENT_MS - 2000);
  last().chat({ data: '{"id":"x","n":2}' });
  expect(on.chat).toHaveBeenCalledExactlyOnceWith({ id: 'x', n: 2 });
  expect(on.topic).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(state()).toBe('open');
});

it('notices a silence, as when a phone leaves the network, but not while the server speaks', () => {
  last().onopen();
  for (let i = 0; i < 6; i++) {
    vi.advanceTimersByTime(10_000);
    last().onmessage({ data: '"ping"' });
  }
  expect(state()).toBe('open');
  expect(on.topic).not.toHaveBeenCalled();
  last().onmessage({ data: '"state"' });
  expect(on.topic).toHaveBeenCalledExactlyOnceWith('state');
  vi.advanceTimersByTime(SILENT_MS + 5000);
  expect(state()).toBe('lost');
});

it('says once that the server refuses, and keeps trying', () => {
  for (let i = 0; i < 3; i++) {
    last().readyState = 2; // what a browser does when the answer isn't an event stream
    last().onerror();
    vi.advanceTimersByTime(1500);
  }
  expect(on.refused).toHaveBeenCalledTimes(1);
  expect(Source.all).toHaveLength(4);
});

it('stops for good when it is told to', () => {
  end();
  vi.advanceTimersByTime(60_000);
  expect(Source.all).toHaveLength(1);
  expect(state()).toBe('connecting');
});
