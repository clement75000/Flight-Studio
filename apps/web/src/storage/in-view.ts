import { useEffect, useRef } from 'react';

/** What a row opened comes into sight once it is there, also at the end of a long list. */
export function useInView(there: boolean) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (there) box.current?.scrollIntoView({ block: 'nearest' });
  }, [there]);
  return box;
}
