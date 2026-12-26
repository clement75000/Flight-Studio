import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cameraOf,
  layout,
  takeTime,
  type Cut,
  type FlightView,
  type Stretch,
  type Placed,
} from '@flight-studio/core';
import { media } from '../shared/api';

/** What is on the screen: a moment of the film, or of the raw footage. */
export type Where =
  | { readonly kind: 'film'; readonly at: number }
  | { readonly kind: 'raw'; readonly seg: string; readonly at: number };
export interface Player {
  readonly where: Where;
  readonly playing: boolean;
  readonly placed: readonly Placed[];
  /** How long the finished film lasts. */
  readonly seconds: number;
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

const speedOf = (p: Placed) => (typeof p.clip['speed'] === 'number' ? p.clip['speed'] : 1);
/** What is on at a moment of the film. */
const onAt = <T extends { readonly to: number }>(list: readonly T[], film: number): T | null =>
  list.find((x) => film < x.to - 0.001) ?? list.at(-1) ?? null;

/**
 * The clip an edit is about at a moment of the film: the one on the picture. One the film leaves out has no
 * picture, so it is meant only while it is the chosen one.
 */
export const clipAt = (placed: readonly Placed[], film: number, chosen = ''): Placed | null =>
  placed.find((p) => p.id === chosen && !p.parts.length && Math.abs(p.from - film) < 0.01) ??
  onAt(placed, film);

/** One stretch of footage to play. */
interface Piece extends Stretch {
  readonly seg: string;
  readonly speed: number;
}
const piecesOf = (placed: readonly Placed[]): Piece[] =>
  placed.flatMap((p) => p.parts.map((x) => ({ ...x, seg: p.clip.seg, speed: speedOf(p) })));

/**
 * Plays the cut from the takes' preview copies, without rendering. Two video elements take turns:
 * the hidden one waits at the start of the next stretch, so a cut shows no gap. The dissolves are not
 * drawn: the picture changes in the middle of each, so the preview lasts as long as the film.
 */
export function useCutPlayer(v: FlightView, cut: Cut): Player {
  const { id, takes } = v;
  const placed = useMemo(() => layout(cut, cameraOf(takes)), [cut, takes]);
  const pieces = useMemo(() => piecesOf(placed), [placed]);
  const seconds = placed.at(-1)?.to ?? 0;
  const [where, setWhere] = useState<Where>({ kind: 'film', at: 0 });
  const [playing, setPlaying] = useState(false);
  const [front, setFront] = useState<0 | 1>(0);
  const [bad, setBad] = useState<readonly [boolean, boolean]>([false, false]);
  const els = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const live = useRef({ where, pieces, front, rate: 1 });
  useEffect(() => {
    live.current = { ...live.current, where, pieces, front };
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
  const cueNext = (p: Piece) => {
    const next = live.current.pieces[live.current.pieces.indexOf(p) + 1];
    if (next) cue(live.current.front ? 0 : 1, next.seg, next.in, next.speed * live.current.rate);
  };
  const show = (w: Where) => {
    live.current.where = w;
    setWhere(w);
    if (w.kind === 'raw') {
      cue(live.current.front, w.seg, w.at, live.current.rate);
      return;
    }
    const p = onAt(live.current.pieces, w.at);
    if (!p) return;
    cue(
      live.current.front,
      p.seg,
      Math.min(p.out, p.in + Math.max(0, w.at - p.from) * p.speed),
      p.speed * live.current.rate,
    );
    cueNext(p);
  };
  const pause = () => {
    for (const v of els.current) v?.pause();
    setPlaying(false);
  };
  const play = (rate = 1) => {
    live.current.rate = rate;
    const w = live.current.where;
    const end = live.current.pieces.at(-1)?.to ?? 0;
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
      const { where: w, pieces: list, front: f, rate } = live.current;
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
      const p = onAt(list, w.at);
      if (!p) return;
      // A clip whose footage is missing is passed over.
      if (v.currentTime < p.out - 0.02 && !v.ended && !v.error) {
        const at = Math.min(
          p.to - 0.002,
          Math.max(w.at, p.from + (v.currentTime - p.in) / p.speed),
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
      cue(other, next.seg, next.in, next.speed * rate);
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
      show({ kind: 'film', at: Math.min(live.current.where.at, seconds) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the cut itself changes
  }, [pieces]);

  const current = where.kind === 'film' ? onAt(placed, where.at) : null;
  const take =
    where.kind === 'raw'
      ? { seg: where.seg, at: where.at }
      : { seg: current?.clip.seg ?? '', at: current ? takeTime(current, where.at) : 0 };
  return {
    where,
    playing,
    placed,
    seconds,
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
