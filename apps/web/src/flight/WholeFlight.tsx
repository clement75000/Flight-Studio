import { memo, useMemo } from 'react';
import type { Cut, FlightView } from '@flight-studio/core';
import { clock } from '../shared/format';
import { skyline } from '../shared/sky';
import { Frames, useSize } from './Frames';
import { BASE, useHeights } from './heights';
import type { Player } from './player';
import { placesOf, unused, withSpace } from './ruler';

/** Everything that was filmed, under its altitude: what the film has is bright, the rest is dim. Slide to look at it. */
export function WholeFlight({
  v,
  cut,
  p,
  found,
}: {
  v: FlightView;
  cut: Cut;
  p: Player;
  /** A place in it is on the picture now. */
  found: () => void;
}) {
  const { start, total, takeAt } = placesOf(v);
  const here = start(p.take.seg) + p.take.at;
  const find = (at: number) => {
    const t = takeAt(at);
    if (!t) return;
    p.pause();
    p.show({ kind: 'raw', seg: t.seg, at: Math.min(t.seconds - 0.1, at - start(t.seg)) });
    found();
  };
  return (
    <div className="track">
      <div className="track-in">
        <Parts v={v} cut={cut} />
        <span className="needle" style={{ left: `${(here / total) * 100}%` }} />
        <input
          className="scrub"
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
    </div>
  );
}

/** What doesn't move while the film plays. */
const Parts = memo(function Parts({ v, cut }: { v: FlightView; cut: Cut }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const heights = useHeights(v);
  const { start, total, takeAt } = placesOf(v);
  const percent = (s: number) => `${(s / total) * 100}%`;
  const shape = useMemo(() => {
    const at = placesOf(v);
    return skyline(
      Array.from({ length: 240 }, (_, i) => {
        const t = (at.total * i) / 239;
        const take = at.takeAt(t);
        return take ? heights.at(take.seg, t - at.start(take.seg)) : 0;
      }),
      BASE,
    );
  }, [v, heights]);
  return (
    <>
      <div className="phases" aria-hidden="true">
        {withSpace(
          v.phases.map((k) => ({ x: ((start(k.seg) + k.t0) / total) * w, text: k.phase })),
        ).map((k) => (
          <span key={k.x} className="phase" style={{ left: k.x }}>
            {k.text}
          </span>
        ))}
      </div>
      <div ref={box} className="whole-picture" style={{ clipPath: shape }}>
        <Frames
          flight={v.id}
          w={w}
          h={h}
          at={(x) => {
            const take = takeAt(x * total);
            return { take, t: x * total - start(take?.seg ?? '') };
          }}
        />
        {unused(cut, v).map(([from, to]) => (
          <span
            key={from}
            className="unused"
            style={{ left: percent(from), width: percent(to - from) }}
          />
        ))}
      </div>
      {v.moments
        .filter((m) => m.kind === 'mark' || m.must)
        .map((m) => (
          <span
            key={m.id}
            className="flag"
            style={{ left: percent(start(m.seg) + m.t0) }}
            title={m.title}
          />
        ))}
    </>
  );
});
