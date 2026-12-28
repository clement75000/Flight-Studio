import { create } from 'zustand';

const FILE = 'flight-studio.timeline';
const read = (): boolean => {
  try {
    return localStorage.getItem(FILE) !== 'hidden';
  } catch {
    return true;
  }
};

/** Whether the cutting room shows its timeline. Kept on this device, for every flight. */
export const useTimelineShown = create<{ shown: boolean; show: (shown: boolean) => void }>(
  (set) => ({
    shown: read(),
    show: (shown) => {
      set({ shown });
      try {
        localStorage.setItem(FILE, shown ? 'shown' : 'hidden');
      } catch {
        // Storage is switched off: it lasts until the page is closed.
      }
    },
  }),
);
