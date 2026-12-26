import { useEffect, useMemo, useRef, useState } from 'react';
import { layout, type Cut, type Placed } from '@flight-studio/core';
import { media } from '../shared/api';

/** What is on the screen: a moment of the film, or of the raw footage. */
export type Where =
  | { readonly kind: 'film'; readonly at: number }
  | { readonly kind: 'raw'; readonly seg: string; readonly at: number };
export interface Player {
  readonly where: Where;
  readonly playing: boolean;
  readonly placed: readonly Placed[];
  /** The clip on screen, when the film is shown. */
  readonly current: Placed | null;
  /** Seconds into the take on screen. */
  readonly take: { readonly seg: string; readonly at: number };
  readonly front: 0 | 1;
  readonly attach: (n: 0 | 1) => (v: HTMLVideoElement | null) => void;
  readonly show: (w: Where) => void;
  readonly play: (rate?: number) => void;
  readonly pause: () => void;
  /** Shows a moment of a take while an edge is dragged there. The place in the film stays. */
  readonly peek: (seg: string, at: number) => void;
  /** Whether the footage on screen can't be shown. */
  readonly broken: boolean;
  /** A video element says that it can, or can't. */
  readonly loaded: (n: 0 | 1, fine: boolean) => void;
}

const inTake = (p: Placed, film: number) => p.clip.in + (film - p.from) * speedOf(p);
const speedOf = (p: Placed) => (typeof p.clip['speed'] === 'number' ? p.clip['speed'] : 1);
export const clipAt = (placed: readonly Placed[], film: number): Placed | null =>
  placed.find((p) => film < p.to - 0.001) ?? placed.at(-1) ?? null;

/**
 * Plays the cut from the takes' preview copies, without rendering. Two video elements take turns:
 * the hidden one waits at the start of the next clip, so a cut shows no gap.
 */
export function useCutPlayer(id: string, cut: Cut): Player {
  const placed = useMemo(() => layout(cut), [cut]);
  const [where, setWhere] = useState<Where>({ kind: 'film', at: 0 });
  const [playing, setPlaying] = useState(false);
  const [front, setFront] = useState<0 | 1>(0);
  const [bad, setBad] = useState<readonly [boolean, boolean]>([false, false]);
  const els = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const live = useRef({ where, placed, front, rate: 1 });
  useEffect(() => {
    live.current = { ...live.current, where, placed, front };
  });

  const cue = (n: 0 | 1, seg: string, at: number, rate: number) => {
    const v = els.current[n];
    if (!v) return;
    const src = media(id, `studio/takes/${seg}.proxy.mp4`);
    if (v.getAttribute('src') !== src) v.src = src;
    if (Math.abs(v.currentTime - at) > 0.04) v.currentTime = at;
    v.playbackRate = Math.min(16, rate);
    v.muted = n !== live.current.front;
  };
  const cueNext = (p: Placed) => {
    const next = live.current.placed[live.current.placed.indexOf(p) + 1];
    if (next)
      cue(
        live.current.front ? 0 : 1,
        next.clip.seg,
        next.clip.in,
        speedOf(next) * live.current.rate,
      );
  };
  const show = (w: Where) => {
    live.current.where = w;
    setWhere(w);
    if (w.kind === 'raw') {
      cue(live.current.front, w.seg, w.at, live.current.rate);
      return;
    }
    const p = clipAt(live.current.placed, w.at);
    if (!p) return;
    cue(live.current.front, p.clip.seg, inTake(p, w.at), speedOf(p) * live.current.rate);
    cueNext(p);
  };
  const pause = () => {
    for (const v of els.current) v?.pause();
    setPlaying(false);
  };
  const play = (rate = 1) => {
    live.current.rate = rate;
    const w = live.current.where;
    const end = live.current.placed.at(-1)?.to ?? 0;
    show(w.kind === 'film' && w.at >= end - 0.05 ? { kind: 'film', at: 0 } : w);
    els.current[live.current.front]?.play().then(
      () => {
        setPlaying(true);
      },
      () => {
        setPlaying(false);
      },
    );
  };

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const { where: w, placed: list, front: f, rate } = live.current;
      const v = els.current[f];
      if (!v) return;
      frame = requestAnimationFrame(tick);
      if (v.seeking) return;
      if (w.kind === 'raw') {
        live.current.where = { ...w, at: v.currentTime };
        setWhere(live.current.where);
        if (v.ended) setPlaying(false);
        return;
      }
      const p = clipAt(list, w.at);
      if (!p) return;
      // A clip whose footage is missing is passed over.
      if (v.currentTime < p.clip.out - 0.02 && !v.ended && !v.error) {
        const at = Math.min(
          p.to - 0.002,
          Math.max(w.at, p.from + (v.currentTime - p.clip.in) / speedOf(p)),
        );
        live.current.where = { kind: 'film', at };
        setWhere(live.current.where);
        return;
      }
      const next = list[list.indexOf(p) + 1];
      if (!next) {
        v.pause();
        setPlaying(false);
        live.current.where = { kind: 'film', at: p.to };
        setWhere(live.current.where);
        return;
      }
      const other = f ? 0 : 1;
      live.current.front = other;
      live.current.where = { kind: 'film', at: next.from };
      cue(other, next.clip.seg, next.clip.in, speedOf(next) * rate);
      void els.current[other]?.play().catch(() => {});
      v.pause();
      v.muted = true;
      setFront(other);
      setWhere(live.current.where);
      cueNext(next);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- everything else is read from the live ref
  }, [playing]);

  // An edit shows its result at once, also while playing: the clip on screen may be gone.
  useEffect(() => {
    if (live.current.where.kind === 'film')
      show({ kind: 'film', at: Math.min(live.current.where.at, placed.at(-1)?.to ?? 0) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the cut itself changes
  }, [placed]);

  const current = where.kind === 'film' ? clipAt(placed, where.at) : null;
  const take =
    where.kind === 'raw'
      ? { seg: where.seg, at: where.at }
      : { seg: current?.clip.seg ?? '', at: current ? inTake(current, where.at) : 0 };
  return {
    where,
    playing,
    placed,
    current,
    take,
    front,
    attach: (n) => (v) => {
      els.current[n] = v;
    },
    show,
    play,
    pause,
    peek: (seg, at) => {
      cue(front, seg, at, 1);
    },
    broken: bad[front],
    loaded: (n, fine) => {
      setBad((b) => (b[n] === !fine ? b : n ? [b[0], !fine] : [!fine, b[1]]));
    },
  };
}
