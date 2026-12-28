import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cameraOf,
  layout,
  shownAt,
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
  /** How much of the front picture is seen, from 0 to 1, and whether the other one is under it. Else it is black. */
  readonly mix: { readonly seen: number; readonly under: boolean };
  /** Seconds into the title page of the opening, while that is on. It has no footage. */
  readonly title: number | null;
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
  readonly speed: number;
}
const piecesOf = (placed: readonly Placed[]): Piece[] =>
  placed.flatMap((p) => p.parts.map((x) => ({ ...x, speed: speedOf(p) })));
const isPage = (p: Piece) => p.seg === '';

/**
 * How far the film is through a dissolve or a dip to black, from 0 to 1, by how long half of it lasts and how far its
 * middle is away. Null outside it.
 */
export function through(half: number, fromMiddle: number): number | null {
  return half > 0 && Math.abs(fromMiddle) < half ? (fromMiddle + half) / (2 * half) : null;
}

const WHOLE = { seen: 1, under: false };
/** Whether the video of a stretch runs before its middle: in a dissolve from footage, not after black or a page. */
const early = (p: Piece, list: readonly Piece[]): boolean => {
  const before = list[list.indexOf(p) - 1];
  return !p.black && p.lead > 0 && before !== undefined && !isPage(before) && !isPage(p);
};
/**
 * How the two pictures lie over each other at a moment of the film. A film that stands still shows its picture whole:
 * going to a clip stops at its start, in the middle of the dissolve or in the dark.
 */
export function mixAt(
  p: Piece,
  next: Piece | null,
  list: readonly Piece[],
  at: number,
  playing: boolean,
): Player['mix'] {
  if (!playing) return WHOLE;
  // Into this one, or out of it into the next.
  const into = p.from > 0 ? through(p.lead, at - p.from) : null;
  const out = next ? through(next.lead, at - p.to) : null;
  if (into !== null)
    return p.black
      ? { seen: 2 * into - 1, under: false }
      : early(p, list)
        ? { seen: into, under: true }
        : WHOLE;
  if (out !== null && next)
    return next.black
      ? { seen: 1 - 2 * out, under: false }
      : early(next, list)
        ? { seen: 1 - out, under: true }
        : WHOLE;
  return WHOLE;
}

/**
 * Plays the cut from the takes' preview copies, without rendering. Two video elements take turns:
 * the hidden one waits at the start of the next stretch, and runs already while the film dissolves into it. They
 * change places in the middle, so the preview lasts as long as the film. A title page has no footage: a clock
 * counts its time. `volume` is how loud the footage is, from 0 to 1.
 */
export function useCutPlayer(v: FlightView, cut: Cut, volume = 1): Player {
  const { id, takes } = v;
  const placed = useMemo(() => layout(cut, cameraOf(takes)), [cut, takes]);
  const pieces = useMemo(() => piecesOf(placed), [placed]);
  const seconds = placed.at(-1)?.to ?? 0;
  const [where, setWhere] = useState<Where>({ kind: 'film', at: 0 });
  const [playing, setPlaying] = useState(false);
  const [front, setFront] = useState<0 | 1>(0);
  const [bad, setBad] = useState<readonly [boolean, boolean]>([false, false]);
  const els = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  /** `rolling`: both videos run, in a dissolve. */
  const live = useRef({ where, pieces, front, rate: 1, rolling: false });
  useEffect(() => {
    live.current = { ...live.current, where, pieces, front };
  });

  useEffect(() => {
    for (const el of els.current) if (el) el.volume = volume;
  }, [volume]);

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
    const list = live.current.pieces;
    const next = list.slice(list.indexOf(p) + 1).find((x) => !isPage(x));
    if (next)
      cue(
        live.current.front ? 0 : 1,
        next.seg,
        // From where the dissolve into it begins. After a dip to black, or a page, it starts by itself.
        next.in - (early(next, list) ? Math.min(next.lead * next.speed, next.in) : 0),
        next.speed * live.current.rate,
      );
  };
  const show = (w: Where) => {
    if (live.current.rolling) els.current[live.current.front ? 0 : 1]?.pause();
    live.current.rolling = false;
    live.current.where = w;
    setWhere(w);
    if (w.kind === 'raw') {
      cue(live.current.front, w.seg, w.at, live.current.rate);
      return;
    }
    const p = onAt(live.current.pieces, w.at);
    if (!p) return;
    if (isPage(p)) {
      els.current[live.current.front]?.pause();
      cueNext(p);
      return;
    }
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
    const on = live.current.where;
    const p = on.kind === 'film' ? onAt(live.current.pieces, on.at) : null;
    if (p && isPage(p)) {
      setPlaying(true);
      return;
    }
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
    let before = performance.now();
    const tick = () => {
      const now = performance.now();
      const passed = (now - before) / 1000;
      before = now;
      const { where: w, pieces: list, front: f, rate } = live.current;
      const v = els.current[f];
      if (!v) return;
      frame = requestAnimationFrame(tick);
      const onPage = w.kind === 'film' && list.length > 0 && onAt(list, w.at)?.seg === '';
      if (v.seeking && !onPage) return;
      if (w.kind === 'raw') {
        live.current.where = { ...w, at: v.currentTime };
        setWhere(live.current.where);
        if (v.ended) setPlaying(false);
        return;
      }
      const p = onAt(list, w.at);
      if (!p) return;
      const other = f ? 0 : 1;
      const next = list[list.indexOf(p) + 1];
      // A clip whose footage is missing is passed over.
      if (
        onPage ? w.at + passed * rate < p.to : v.currentTime < p.out - 0.02 && !v.ended && !v.error
      ) {
        const at = Math.min(
          p.to - 0.002,
          onPage ? w.at + passed * rate : Math.max(w.at, p.from + (v.currentTime - p.in) / p.speed),
        );
        live.current.where = { kind: 'film', at };
        setWhere(live.current.where);
        const second = els.current[other];
        if (live.current.rolling && at > p.from + p.lead && !(next && at > p.to - next.lead)) {
          // The dissolve into this one is over: the other video goes to where the next begins.
          live.current.rolling = false;
          second?.pause();
          cueNext(p);
        } else if (!live.current.rolling && next && early(next, list) && at > p.to - next.lead) {
          live.current.rolling = true;
          void second?.play().catch(() => {});
        }
        return;
      }
      if (!next) {
        v.pause();
        setPlaying(false);
        live.current.where = { kind: 'film', at: p.to };
        setWhere(live.current.where);
        return;
      }
      live.current.where = { kind: 'film', at: next.from };
      setWhere(live.current.where);
      if (isPage(next)) {
        // The last picture stays under the page while it comes in.
        v.pause();
        cueNext(next);
        return;
      }
      live.current.front = other;
      const second = els.current[other];
      if (live.current.rolling && second) second.muted = false;
      else {
        live.current.rolling = false;
        cue(other, next.seg, next.in, next.speed * rate);
        void second?.play().catch(() => {});
        v.pause();
      }
      v.muted = true;
      setFront(other);
      if (!live.current.rolling) cueNext(next);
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
      : ((current && shownAt(current, where.at)) ?? {
          seg: current?.clip.seg ?? '',
          at: current?.clip.in ?? 0,
        });
  const piece = where.kind === 'film' ? onAt(pieces, where.at) : null;
  const after = piece && pieces[pieces.indexOf(piece) + 1];
  return {
    where,
    playing,
    placed,
    seconds,
    current,
    take,
    front,
    mix:
      piece && where.kind === 'film'
        ? mixAt(piece, after ?? null, pieces, where.at, playing)
        : WHOLE,
    title:
      piece && where.kind === 'film' && isPage(piece) ? piece.in + where.at - piece.from : null,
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
