import { isDrawn, type FlightView } from '@flight-studio/core';
import type { Player } from './player';

/** The picture, with the titles roughly where the render puts them. */
export function Screen({ v, p }: { v: FlightView; p: Player }) {
  const c = p.current;
  const text =
    c && !isDrawn(c.clip) && p.where.at - c.from < 5
      ? {
          title: typeof c.clip['title'] === 'string' ? c.clip['title'] : '',
          sub: typeof c.clip['sub'] === 'string' ? c.clip['sub'] : '',
        }
      : null;
  const end = c?.id === 'intro' || c?.id === 'outro';
  const at = c?.clip['titleAt'];
  const place = at === 'top' || at === 'bottom' ? `card centre ${at}` : 'card centre';
  return (
    <div className="screen two-up" aria-label={`Preview of ${v.title}`} role="group">
      <div className="frame">
        {([0, 1] as const).map((n) => (
          <video
            key={n}
            ref={p.attach(n)}
            className={p.front === n ? 'front' : ''}
            preload="auto"
            playsInline
            aria-hidden={p.front !== n}
            tabIndex={-1}
          />
        ))}
        {text && (text.title || text.sub) && (
          <div className={end ? place : 'card'}>
            {text.title && <strong>{text.title}</strong>}
            {text.sub && <span>{text.sub}</span>}
          </div>
        )}
        {c && typeof c.clip['speed'] === 'number' && c.clip['speed'] > 1 && (
          <span className="speed">×{c.clip['speed']}</span>
        )}
      </div>
    </div>
  );
}
