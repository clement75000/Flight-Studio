import { useLocation } from 'react-router';
import { z } from 'zod';
import { create } from 'zustand';
import type { FlightView } from '@flight-studio/core';
import { useFlight } from '../shared/api';
import { useMedia, useWide } from '../shared/use-media';
import { NEXT } from './names';

/** How large the panel may be, in pixels, at the side and at the bottom. */
export const SIZES = { side: { min: 320, max: 720 }, bottom: { min: 240, max: 720 } } as const;
export type Place = keyof typeof SIZES;
/** What the panel shows: what waits for an answer, a conversation, the earlier ones, or a new cut. */
export type Part = 'waits' | 'talk' | 'earlier' | 'again';

const FILE = 'flight-studio-claude';
const keptSchema = z.object({
  /** Beside a page it stays as it was left, but on the log and the publish page. Elsewhere it opens when asked. */
  open: z.boolean().default(true),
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
/** What waits for an answer now. */
export const waitKey = (flight: string, v?: Pick<FlightView, 'proposal' | 'styleOffer'>): string =>
  `${flight} ${JSON.stringify([v?.proposal ?? null, v?.styleOffer ?? null])}`;
/** Where the cutting room's keys end when its picture is at its smallest. */
const KEYS_END = 470;
/** Room is left for the page. */
export const clamp = (place: Place, n: number): number => {
  const { min, max } = SIZES[place];
  const room = place === 'side' ? innerWidth - 1000 : innerHeight * 0.7;
  return Math.round(Math.max(min, Math.min(max, room, n || Math.min(340, innerHeight - KEYS_END))));
};

interface Claude extends Kept {
  /** The flight it was opened on, where it doesn't stay open by itself. */
  readonly over: string;
  /** What waited when it was hidden on the log or the publish page: the same thing doesn't open it again. */
  readonly hidden: string;
  /** The conversation on show, by flight; '' is a new one. Not there: the newest. */
  readonly here: Readonly<Record<string, string>>;
  /** What was chosen, and what waited then: something new that waits is shown first. */
  readonly part: { readonly name: Part; readonly of: string } | null;
  /** Words not sent yet, by conversation or flight. Hiding the panel keeps them. */
  readonly drafts: Readonly<Record<string, string>>;
  /** How many changes were just rejected, by flight: they can be brought back until something else is asked. */
  readonly rejected: Readonly<Record<string, number>>;
  resize: (place: Place, size: number) => void;
  setOpen: (open: boolean) => void;
  setOver: (flight: string, hidden?: string) => void;
  turnTo: (name: Part, of: string) => void;
  talk: (flight: string, chat: string) => void;
  draft: (of: string, text: string) => void;
  reject: (flight: string, changes: number) => void;
}
export const useClaude = create<Claude>((set, get) => {
  const keep = (change: Partial<Kept>) => {
    set(change);
    const { open, side, bottom } = get();
    try {
      localStorage.setItem(FILE, JSON.stringify({ open, side, bottom }));
    } catch {
      /* it is as it is until the page is closed */
    }
  };
  return {
    ...read(),
    over: '',
    hidden: '',
    here: {},
    part: null,
    drafts: {},
    rejected: {},
    resize: (place, size) => {
      keep({ [place]: clamp(place, size) });
    },
    setOpen: (open) => {
      keep({ open });
    },
    setOver: (over, hidden = get().hidden) => {
      set({ over, hidden });
    },
    turnTo: (name, of) => {
      set({ part: { name, of } });
    },
    talk: (flight, chat) => {
      set({ here: { ...get().here, [flight]: chat } });
    },
    draft: (of, text) => {
      set({ drafts: { ...get().drafts, [of]: text } });
    },
    reject: (flight, changes) => {
      set({ rejected: { ...get().rejected, [flight]: changes } });
    },
  };
});

/** Where the panel is, and whether it is on the page: beside it only when both fit, over it on a narrow screen.
    The log and the publish page keep their room for the picture until something waits for an answer. */
export function usePanel(flight: string | null) {
  const { open, over, hidden, setOpen, setOver } = useClaude();
  const { pathname } = useLocation();
  const wide = useWide();
  const narrow = useMedia('(max-width: 700px)');
  const low = useMedia('(max-height: 700px)');
  const place: Place | 'sheet' = wide ? 'side' : narrow || low ? 'sheet' : 'bottom';
  // Flying and choosing what to film need the whole page.
  const beside = wide && flight !== null && flight !== NEXT && !pathname.startsWith('/record');
  const stays = beside && !/^\/flight\/[^/]+(\/publish)?\/?$/.test(pathname);
  const { data: v } = useFlight(flight ?? '', beside);
  const key = waitKey(flight ?? '', v);
  const calls = beside && Boolean(v?.proposal ?? v?.styleOffer) && hidden !== key;
  const on = flight !== null && (stays ? open : over === flight || calls);
  return {
    place,
    on,
    show: (yes: boolean) => {
      if (stays) setOpen(yes);
      else if (yes) setOver(flight ?? '');
      else setOver('', key);
    },
  };
}
