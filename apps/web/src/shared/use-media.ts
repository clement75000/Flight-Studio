import { useCallback, useState, useSyncExternalStore } from 'react';

export function useMedia(query: string): boolean {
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
/** Whether a panel fits beside a page. */
export const useWide = () => useMedia('(min-width: 1180px)');

/** How wide an element is, as it changes, or the one around it that `around` names. 0 until it is there. */
export function useWidth(
  around?: string,
): [(el: HTMLElement | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(0);
  const ref = useCallback(
    (el: HTMLElement | null) => {
      const of = around ? el?.closest(around) : el;
      if (!of) return;
      setWidth(of.getBoundingClientRect().width);
      const o = new ResizeObserver(() => {
        setWidth(of.getBoundingClientRect().width);
      });
      o.observe(of);
      return () => {
        o.disconnect();
      };
    },
    [around],
  );
  return [ref, width];
}
