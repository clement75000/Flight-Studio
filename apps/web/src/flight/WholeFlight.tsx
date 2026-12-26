import { memo } from 'react';
import type { Cut, FlightView } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Profile } from '../shared/Profile';
import type { Player } from './player';

/** The whole flight under the film: what was kept is lit, what was left out is dim. Press to look at it. */
export function WholeFlight({
  v,
  cut,
  p,
  top,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  top: number;
}) {
  const { starts, total } = placesOf(v);
  const here = (starts[p.take.seg] ?? 0) + p.take.at;
  const find = (at: number) => {
    const t = v.takes.findLast((k) => (starts[k.seg] ?? 0) <= at) ?? v.takes[0];
    if (t) {
      p.pause();
      p.show({ kind: 'raw', seg: t.seg, at: Math.min(t.seconds - 0.1, at - (starts[t.seg] ?? 0)) });
    }
  };
  return (
    <div className="flight-strip whole">
      <Parts v={v} cut={cut} top={top} />
      <span className="needle" style={{ left: `${(here / total) * 100}%` }} />
      <input
        type="range"
        min={0}
        max={total}
        step={0.1}
        value={here}
        aria-label="Look through the whole flight"
        aria-valuetext={clock(here)}
        onChange={(e) => {
          find(Number(e.target.value));
        }}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
          if (!by || e.altKey) return;
          e.preventDefault();
          find(Math.max(0, Math.min(total, here + by * (e.shiftKey ? 30 : 5))));
        }}
      />
    </div>
  );
}

function placesOf(v: FlightView) {
  const starts: Record<string, number> = {};
  let total = 0;
  for (const t of v.takes) {
    starts[t.seg] = total;
    total += t.seconds;
  }
  return { starts, total };
}

/** What doesn't move while the film plays. */
const Parts = memo(function Parts({ v, cut, top }: { v: FlightView; cut: Cut; top: number }) {
  const { starts, total } = placesOf(v);
  const x = (seg: string, at: number) => `${(((starts[seg] ?? 0) + at) / total) * 100}%`;
  const wide = (s: number) => `${(s / total) * 100}%`;
  return (
    <>
      {[cut.intro, ...cut.clips, cut.outro]
        .filter((c) => c.seg in starts)
        .map((c, i) => (
          <span
            key={i}
            className="used"
            style={{ left: x(c.seg, c.in), width: wide(c.out - c.in) }}
          />
        ))}
      {v.takes.map((t) => (
        <span
          key={t.seg}
          className="one-take"
          style={{ left: x(t.seg, 0), width: wide(t.seconds) }}
        >
          <Profile
            points={v.profile.filter((k) => k.seg === t.seg)}
            from={0}
            to={t.seconds}
            top={top}
          />
        </span>
      ))}
      {v.phases
        .filter((k) => (k.t1 - k.t0) / total > 0.06)
        .map((k) => (
          <span key={`${k.seg}${k.phase}`} className="phase" style={{ left: x(k.seg, k.t0) }}>
            {k.phase}
          </span>
        ))}
      {v.moments
        .filter((m) => m.kind === 'mark' || m.must)
        .map((m) => (
          <span key={m.id} className="flag" style={{ left: x(m.seg, m.t0) }} title={m.title} />
        ))}
    </>
  );
});
