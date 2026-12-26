import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { create } from 'zustand';

/** How wide the windows may be, in pixels. */
export const WIDTH = { min: 320, max: 720 } as const;

const FILE = 'flight-studio-chats';
const FLIGHTS = 20;
const keptSchema = z.object({
  open: z.record(z.string(), z.array(z.string()).max(50)).default({}),
  side: z.number().default(380),
  /** The windows are hidden behind their key at the right edge. They stay open. */
  away: z.boolean().default(false),
});
type Kept = z.infer<typeof keptSchema>;
function read(): Kept {
  try {
    const r = keptSchema.safeParse(JSON.parse(localStorage.getItem(FILE) ?? '{}'));
    if (r.success) return r.data;
  } catch {
    /* no storage, or not ours */
  }
  return keptSchema.parse({});
}
/** Room is left for the page. */
export const clamp = (n: number): number =>
  Math.round(Math.max(WIDTH.min, Math.min(WIDTH.max, innerWidth - 1000, n)));

interface Chats extends Kept {
  /** The window to look at: the only one a narrow screen shows. */
  readonly front: string;
  /** A window just asked for, until the keyboard is in it. Those remembered from before don't take it. */
  readonly focus: string;
  /** Replies not sent yet. Hiding a window keeps them. */
  readonly drafts: Readonly<Record<string, string>>;
  show: (flight: string, chat: string) => void;
  hide: (flight: string, chat: string) => void;
  hideAll: (flight: string) => void;
  putAway: (away: boolean) => void;
  resize: (width: number) => void;
  draft: (chat: string, text: string) => void;
}
export const useChatWindows = create<Chats>((set, get) => {
  const keep = (change: Partial<Kept>) => {
    set(change);
    const { open, side, away } = get();
    // The flights shown last; older ones are let go.
    const last = Object.fromEntries(
      Object.entries(open)
        .filter(([, v]) => v.length)
        .slice(-FLIGHTS),
    );
    try {
      localStorage.setItem(FILE, JSON.stringify({ open: last, side, away }));
    } catch {
      /* the windows are as they are until the page is closed */
    }
  };
  const windows = (flight: string, list: string[]) => {
    const { [flight]: _old, ...rest } = get().open;
    keep({ open: { ...rest, [flight]: list } });
  };
  return {
    ...read(),
    front: '',
    focus: '',
    drafts: {},
    show: (flight, chat) => {
      const now = get().open[flight] ?? [];
      set({ front: chat, focus: chat, away: false });
      windows(flight, now.includes(chat) ? now : [...now, chat]);
    },
    hide: (flight, chat) => {
      windows(
        flight,
        (get().open[flight] ?? []).filter((c) => c !== chat),
      );
    },
    hideAll: (flight) => {
      windows(flight, []);
    },
    putAway: (away) => {
      keep({ away });
    },
    resize: (width) => {
      keep({ side: clamp(width) });
    },
    draft: (chat, text) => {
      set({ drafts: { ...get().drafts, [chat]: text } });
    },
  };
});

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const m = matchMedia(query);
      m.addEventListener('change', changed);
      return () => {
        m.removeEventListener('change', changed);
      };
    },
    () => matchMedia(query).matches,
  );
}
/** The windows are docked on the right, beside the page. A phone has no room for both: there they are a sheet. */
export function usePlace(): 'side' | 'sheet' {
  const narrow = useMedia('(max-width: 700px)');
  const low = useMedia('(max-height: 500px) and (max-width: 1180px)');
  return narrow || low ? 'sheet' : 'side';
}
