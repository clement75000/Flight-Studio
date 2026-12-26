import { create } from 'zustand';
import {
  commit,
  history,
  redo,
  undo,
  type Cut,
  type FlightView,
  type History,
} from '@flight-studio/core';
import { ApiError, call, flightUrl, keys, queries } from '../shared/api';
import { useServerLink } from '../shared/server-link';

interface Editor {
  readonly id: string;
  readonly cut: History<Cut> | null;
  readonly selected: string;
  readonly save: 'saved' | 'waiting' | 'saving' | 'conflict' | 'failed';
  readonly error: string;
  /** Whether everything about the selected clip is on show. Null: only where there is room for it. */
  readonly more: boolean | null;
  setMore: (more: boolean) => void;
  /** Takes the server's cut, unless it is one of ours or ours is newer. */
  sync: (v: FlightView) => void;
  edit: (f: (cut: Cut) => Cut) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string) => void;
  /** Writes now what is not written yet. False when it could not be. */
  flush: (leaving?: boolean) => Promise<boolean>;
  /** The server is about to put another cut here, maybe one we had before: take it, whichever it is. */
  expectAnother: () => void;
  /** Goes on with the server's cut. Ours is one step back, so nothing is lost. */
  takeTheirs: () => Promise<void>;
}

let revision = '';
let known = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let writing: Promise<boolean> | null = null;

export const useEditor = create<Editor>((set, get) => {
  const change = (cut: History<Cut>) => {
    if (cut === get().cut) return;
    set({ cut, ...(get().save === 'conflict' ? {} : { save: 'waiting' }) });
    clearTimeout(timer);
    timer = setTimeout(() => {
      void get().flush();
    }, 700);
  };
  const write = async (leaving: boolean): Promise<boolean> => {
    const { id, cut } = get();
    if (!cut) return true;
    const sent = cut.now;
    set({ save: 'saving' });
    try {
      const r = await call<{ revision: string }>(
        'PUT',
        `${flightUrl(id)}/cut`,
        { cut: sent, revision },
        leaving,
      );
      if (get().id !== id) return true;
      revision = r.revision;
      known.add(revision);
      queries.setQueryData<FlightView>(
        keys.flight(id),
        (v) =>
          v && { ...v, cut: sent, revision, films: v.films.map((f) => ({ ...f, current: false })) },
      );
      void queries.invalidateQueries({ queryKey: keys.flight(id) });
      if (get().cut?.now === sent) {
        set({ save: 'saved', error: '' });
        return true;
      }
      return await write(false);
    } catch (e) {
      const conflict = e instanceof ApiError && e.status === 409;
      set({
        save: conflict ? 'conflict' : 'failed',
        error: conflict ? '' : e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  };
  return {
    id: '',
    cut: null,
    selected: 'intro',
    save: 'saved',
    error: '',
    more: null,
    setMore: (more) => {
      set({ more });
    },
    sync: (v) => {
      const s = get();
      if (s.id !== v.id) {
        clearTimeout(timer);
        known = new Set([v.revision]);
        revision = v.revision;
        set({
          id: v.id,
          cut: v.cut && history(v.cut),
          selected: 'intro',
          save: 'saved',
          error: '',
        });
      } else if (!known.has(v.revision)) {
        if (s.save !== 'saved') {
          set({ save: 'conflict' });
          return;
        }
        known.add(v.revision);
        revision = v.revision;
        // A new cut from Claude is one step of the history, so it can be undone.
        set({ cut: v.cut && (s.cut ? commit(s.cut, v.cut) : history(v.cut)) });
      }
    },
    edit: (f) => {
      const { cut } = get();
      if (cut) change(commit(cut, f(cut.now)));
    },
    undo: () => {
      const { cut } = get();
      if (cut) change(undo(cut));
    },
    redo: () => {
      const { cut } = get();
      if (cut) change(redo(cut));
    },
    select: (selected) => {
      set({ selected });
    },
    flush: async (leaving = false) => {
      clearTimeout(timer);
      while (writing) await writing;
      if (get().save === 'saved') return true;
      if (get().save === 'conflict') return false;
      writing = write(leaving);
      try {
        return await writing;
      } finally {
        writing = null;
      }
    },
    expectAnother: () => {
      known = new Set([revision]);
    },
    takeTheirs: async () => {
      const { id } = get();
      try {
        const v = await call<FlightView>('GET', flightUrl(id));
        const { cut } = get();
        if (get().id !== id) return;
        clearTimeout(timer);
        known = new Set([v.revision]);
        revision = v.revision;
        set({
          cut: v.cut && (cut ? commit(cut, v.cut) : history(v.cut)),
          save: 'saved',
          error: '',
        });
        queries.setQueryData(keys.flight(id), v);
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e) });
      }
    },
  };
});

// What could not be written while the server was away is written as soon as it is back.
useServerLink.subscribe((now, before) => {
  if (now.state === 'open' && before.state === 'lost' && useEditor.getState().save === 'failed')
    void useEditor.getState().flush();
});
