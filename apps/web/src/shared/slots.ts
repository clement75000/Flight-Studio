import { createContext, useContext } from 'react';

/** Places outside a page that it may fill with a portal. Null while they are not there. */
interface Slots {
  /** In the top bar, for the flight's own bar: only where both fit on one line. */
  readonly bar: HTMLElement | null;
  /** Under the page and Claude's panel beside it, as wide as the window. */
  readonly under: HTMLElement | null;
}
export const Slots = createContext<Slots>({ bar: null, under: null });
export const useSlots = () => useContext(Slots);
