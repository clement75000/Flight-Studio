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

/** The cut of one flight as it is being edited, and how far it is saved. */
interface Draft {
  readonly id: string;
  readonly cut: History<Cut> | null;
  readonly selected: string;
  readonly save: 'saved' | 'waiting' | 'saving' | 'conflict' | 'failed';
  readonly error: string;
  /** The server's version this goes on from, and those that hold nothing new for it. */
  readonly revision: string;
  readonly known: ReadonlySet<string>;
}
interface Editor extends Draft {
  /** Cuts of other flights that are not saved yet. Each is here again when its flight is opened. */
  readonly kept: Readonly<Record<string, Draft>>;
  /** Whether everything about the selected clip is on show. Null: only where there is room for it. */
  readonly more: boolean | null;
  setMore: (more: boolean) => void;
  /** Takes the server's cut, unless it is one of ours or ours is newer. */
  sync: (v: FlightView) => void;
  edit: (f: (cut: Cut) => Cut) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string) => void;
  /** Writes now what is not written yet, of the open flight or another. False when it could not be. */
  flush: (o?: { id?: string; leaving?: boolean }) => Promise<boolean>;
  /** The server is about to put another cut here, maybe one we had before: take it, whichever it is. */
  expectAnother: () => void;
  /** Goes on with the server's cut. Ours is one step back, so nothing is lost. */
  takeTheirs: () => Promise<void>;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const writing = new Map<string, Promise<boolean>>();

/** A flight's cut as it is here: the open one, or one that waits to be saved. */
export const draftOf = (s: Editor, id: string): Draft | undefined => (s.id === id ? s : s.kept[id]);
/** Whether closing the page would lose something. */
export const unsaved = (s: Editor): boolean =>
  s.save === 'failed' || s.save === 'conflict' || Object.keys(s.kept).length > 0;

export const useEditor = create<Editor>((set, get) => {
  const drop = (id: string) => {
    set({ kept: Object.fromEntries(Object.entries(get().kept).filter(([k]) => k !== id)) });
  };
  const put = (id: string, part: Partial<Draft>) => {
    const { kept } = get();
    if (get().id === id) set(part);
    else if (part.save === 'saved') drop(id);
    else if (kept[id]) set({ kept: { ...kept, [id]: { ...kept[id], ...part } } });
  };
  const change = (cut: History<Cut>) => {
    if (cut === get().cut) return;
    set({ cut, ...(get().save === 'conflict' ? {} : { save: 'waiting' }) });
    clearTimeout(timer);
    timer = setTimeout(() => {
      void get().flush();
    }, 700);
  };
  /** The flight may be left while this runs: it writes the one it began with. */
  const write = async (id: string, leaving: boolean): Promise<boolean> => {
    const d = draftOf(get(), id);
    if (!d?.cut) return true;
    const sent = d.cut.now;
    put(id, { save: 'saving' });
    try {
      const { revision } = await call<{ revision: string }>(
        'PUT',
        `${flightUrl(id)}/cut`,
        { cut: sent, revision: d.revision },
        leaving,
      );
      queries.setQueryData<FlightView>(
        keys.flight(id),
        (v) =>
          v && { ...v, cut: sent, revision, films: v.films.map((f) => ({ ...f, current: false })) },
      );
      void queries.invalidateQueries({ queryKey: keys.flight(id) });
      const now = draftOf(get(), id);
      if (!now) return true;
      put(id, { revision, known: new Set([...now.known, revision]) });
      if (now.cut?.now === sent) {
        put(id, { save: 'saved', error: '' });
        return true;
      }
      return await write(id, false);
    } catch (e) {
      // The flight was deleted: there is nothing left to save it to.
      if (e instanceof ApiError && e.status === 404 && get().id !== id) {
        drop(id);
        return true;
      }
      const conflict = e instanceof ApiError && e.status === 409;
      put(id, {
        save: conflict ? 'conflict' : 'failed',
        error: conflict ? '' : e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  };
  /** Opens a flight's cut. What is not saved of the one before is put aside, and saved from there. */
  const open = (v: FlightView) => {
    const { id, cut, selected, save, error, revision, known, kept } = get();
    clearTimeout(timer);
    const { [v.id]: mine, ...others } = kept;
    const left = save !== 'saved' && cut !== null;
    set({
      kept: left
        ? { ...others, [id]: { id, cut, selected, save, error, revision, known } }
        : others,
      ...(mine ?? {
        id: v.id,
        cut: v.cut && history(v.cut),
        selected: 'intro',
        save: 'saved',
        error: '',
        revision: v.revision,
        known: new Set([v.revision]),
      }),
    });
    if (left) void get().flush({ id });
    if (!mine) return;
    if (mine.known.has(v.revision)) void get().flush();
    else if (!writing.has(v.id)) set({ save: 'conflict' });
  };
  return {
    id: '',
    cut: null,
    selected: 'intro',
    save: 'saved',
    error: '',
    revision: '',
    known: new Set(),
    kept: {},
    more: null,
    setMore: (more) => {
      set({ more });
    },
    sync: (v) => {
      const s = get();
      if (s.id !== v.id) open(v);
      else if (!s.known.has(v.revision)) {
        // It may be ours, on its way: the flight is read again once that is known.
        if (writing.has(v.id)) return;
        if (s.save !== 'saved') {
          set({ save: 'conflict' });
          return;
        }
        set({
          known: new Set([...s.known, v.revision]),
          revision: v.revision,
          // A new cut from Claude is one step of the history, so it can be undone.
          cut: v.cut && (s.cut ? commit(s.cut, v.cut) : history(v.cut)),
        });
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
    flush: async ({ id = get().id, leaving = false } = {}) => {
      if (id === get().id) clearTimeout(timer);
      while (writing.has(id)) await writing.get(id);
      const save = draftOf(get(), id)?.save ?? 'saved';
      if (save === 'saved') return true;
      if (save === 'conflict') return false;
      const w = write(id, leaving);
      writing.set(id, w);
      try {
        return await w;
      } finally {
        writing.delete(id);
      }
    },
    expectAnother: () => {
      set({ known: new Set([get().revision]) });
    },
    takeTheirs: async () => {
      const { id } = get();
      try {
        const v = await call<FlightView>('GET', flightUrl(id));
        const { cut } = get();
        if (get().id !== id) return;
        clearTimeout(timer);
        set({
          known: new Set([v.revision]),
          revision: v.revision,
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
  if (now.state !== 'open' || before.state !== 'lost') return;
  const s = useEditor.getState();
  for (const d of [s, ...Object.values(s.kept)])
    if (d.save === 'failed') void s.flush({ id: d.id });
});
