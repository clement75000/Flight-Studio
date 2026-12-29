import { create } from 'zustand';

export type ShownAs = 'pictures' | 'progress';
const FILE = 'flight-studio.flights';
const read = (): ShownAs => {
  try {
    return localStorage.getItem(FILE) === 'progress' ? 'progress' : 'pictures';
  } catch {
    return 'pictures';
  }
};

/** How the Flights page shows the flights. Kept on this device; an address that says so goes before it. */
export const useKeptAs = create<{ as: ShownAs; keep: (as: ShownAs) => void }>((set) => ({
  as: read(),
  keep: (as) => {
    set({ as });
    try {
      localStorage.setItem(FILE, as);
    } catch {
      // Storage is switched off: it lasts until the page is closed.
    }
  },
}));
