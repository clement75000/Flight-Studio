import { useEffect, useRef } from 'react';
import { windowOf, type ShortClip } from '@flight-studio/core';
import { media } from '../shared/api';

/** A still of a take, at a moment of it. */
export function Still({
  id,
  seg,
  at,
  style,
}: {
  id: string;
  seg: string;
  at: number;
  style?: React.CSSProperties;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (el && el.readyState > 0) el.currentTime = at;
  }, [at]);
  return (
    <video
      ref={video}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      style={style}
      src={media(id, `studio/takes/${seg}.proxy.mp4`)}
      onLoadedMetadata={(e) => {
        e.currentTarget.currentTime = at;
      }}
    />
  );
}

/** About how a shot looks on a phone: its part of the picture, and its words. */
export function Framed({
  id,
  c,
  at,
  plain = false,
}: {
  id: string;
  c: ShortClip;
  at: number;
  /** Without its words, where the picture is too small to read them. */
  plain?: boolean;
}) {
  const { x, w } = windowOf(c.layout === 'split' ? null : c.box);
  return (
    <div className="upright framed" aria-hidden="true">
      <Still
        id={id}
        seg={c.seg}
        at={at}
        style={{ width: `${(1920 / w) * 100}%`, insetInlineStart: `${(-x / w) * 100}%` }}
      />
      {!plain && c.layout === 'full' && c.title && <b>{c.title}</b>}
      {!plain && c.layout === 'full' && c.sub && <span className="framed-sub">{c.sub}</span>}
      {!plain && c.text && <span className="framed-text">{c.text}</span>}
    </div>
  );
}
