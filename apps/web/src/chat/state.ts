import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { create } from 'zustand';

/** How large the windows may be, in pixels, at the side and at the bottom. */
export const SIZES = { side: { min: 320, max: 720 }, bottom: { min: 220, max: 720 } } as const;
export type Place = keyof typeof SIZES;

const FILE = 'flight-studio-chats';
const FLIGHTS = 20;
const keptSchema = z.object({
  open: z.record(z.string(), z.array(z.string()).max(50)).default({}),
  place: z.enum(['side', 'bottom']).default('side'),
  side: z.number().default(380),
  /** 0 until the user chooses: as high as the cutting room's keys leave. */
  bottom: z.number().default(0),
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
/** The cutting room's picture is at its smallest and its keys end here. */
const KEYS_END = 490;
/** Room is left for the page. */
export const clamp = (place: Place, n: number): number => {
  const { min, max } = SIZES[place];
  const room = place === 'side' ? innerWidth - 1000 : innerHeight * 0.7;
  const wish = n || Math.min(340, innerHeight - KEYS_END);
  return Math.round(Math.max(min, Math.min(max, room, wish)));
};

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
  move: (place: Place) => void;
  resize: (place: Place, size: number) => void;
  draft: (chat: string, text: string) => void;
}
export const useChatWindows = create<Chats>((set, get) => {
  const keep = (change: Partial<Kept>) => {
    set(change);
    const { open, place, side, bottom } = get();
    // The flights shown last; older ones are let go.
    const last = Object.fromEntries(
      Object.entries(open)
        .filter(([, v]) => v.length)
        .slice(-FLIGHTS),
    );
    try {
      localStorage.setItem(FILE, JSON.stringify({ open: last, place, side, bottom }));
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
      set({ front: chat, focus: chat });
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
    move: (place) => {
      keep({ place });
    },
    resize: (place, size) => {
      keep({ [place]: clamp(place, size) });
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
/** Where the windows can be: beside the page only when both fit, and over it on a narrow screen. */
export function usePlace(): { place: Place | 'sheet'; canMove: boolean } {
  const chosen = useChatWindows((s) => s.place);
  const canMove = useMedia('(min-width: 1180px)');
  const narrow = useMedia('(max-width: 700px)');
  const low = useMedia('(max-height: 700px)');
  if ((narrow || low) && !canMove) return { place: 'sheet', canMove: false };
  return { place: canMove ? chosen : 'bottom', canMove };
}
