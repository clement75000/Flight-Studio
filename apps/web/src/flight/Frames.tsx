import { useEffect, useRef, useState, type RefObject } from 'react';
import { THUMB, type TakeInfo } from '@flight-studio/core';
import { media } from '../shared/api';

/** The size of an element, as it changes. */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const box = useRef<T>(null);
  const [size, setSize] = useState({ w: 900, h: 140 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => {
      if (e) setSize({ w: e.contentRect.width, h: e.contentRect.height });
    });
    o.observe(el);
    return () => {
      o.disconnect();
    };
  }, []);
  return [box, size];
}

/** Frames of the footage side by side, as high as the timeline. A narrow stretch shows the middle of one. */
export function Frames({
  flight,
  w,
  h,
  at,
}: {
  flight: string;
  w: number;
  h: number;
  /** The take and the second in it, for a place between 0 and 1. */
  at: (place: number) => { take: TakeInfo | undefined; t: number };
}) {
  const tile = Math.round((h * THUMB.w) / THUMB.h);
  if (tile <= 0) return null;
  const count = Math.min(80, Math.max(1, Math.ceil(w / tile)));
  return (
    <span className="frames">
      {Array.from({ length: count }, (_, i) => {
        const { take, t } = at((i + 0.5) / count);
        if (!take?.thumbs) return <i key={i} />;
        const n = Math.min(take.thumbs.count - 1, Math.floor(t / take.thumbs.every));
        const rows = Math.ceil(take.thumbs.count / THUMB.columns);
        const x = (n % THUMB.columns) * tile;
        const y = Math.floor(n / THUMB.columns) * h;
        return (
          <i key={i}>
            <b
              style={{
                width: tile,
                backgroundImage: `url("${media(flight, `studio/takes/${take.seg}.thumbs.jpg`)}")`,
                backgroundSize: `${THUMB.columns * tile}px ${rows * h}px`,
                backgroundPosition: `-${x}px -${y}px`,
              }}
            />
          </i>
        );
      })}
    </span>
  );
}
