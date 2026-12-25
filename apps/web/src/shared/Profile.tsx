import type { ProfilePoint } from '@flight-studio/core';

/** The altitude flown, as a filled line: x is seconds of the take, scaled to the box. */
export function Profile({
  points,
  from,
  to,
  top,
  className = '',
}: {
  points: readonly ProfilePoint[];
  from: number;
  to: number;
  top: number;
  className?: string;
}) {
  if (points.length < 2 || to <= from) return null;
  const inside = points.filter(
    (p, i) =>
      (p.t >= from && p.t <= to) ||
      ((points[i + 1]?.t ?? -1) > from && p.t < from) ||
      ((points[i - 1]?.t ?? Infinity) < to && p.t > to),
  );
  if (inside.length < 2) return null;
  const xy = inside.map(
    (p) =>
      `${(((p.t - from) / (to - from)) * 1000).toFixed(1)},${(96 - (Math.max(0, p.alt) / Math.max(1, top)) * 88).toFixed(1)}`,
  );
  const first = xy[0]?.split(',')[0] ?? '0';
  const last = xy.at(-1)?.split(',')[0] ?? '1000';
  return (
    <svg
      className={`profile ${className}`}
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points={`${first},100 ${xy.join(' ')} ${last},100`} />
      <polyline points={xy.join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
