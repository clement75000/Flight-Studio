import type { CSSProperties, ReactNode } from 'react';
import type { FlightView } from '@flight-studio/core';
import { coverUrl, media } from '../shared/api';
import { Picture } from '../shared/Picture';
import { skyline, withRoom } from '../shared/sky';

/** Where the film will be, there is the flight: its footage under its own altitude, and what comes next in the sky. */
export function FilmToBe({
  v,
  title,
  children,
}: {
  v: FlightView;
  title: string;
  children: ReactNode;
}) {
  // The large picture is only made for Flights: this page asks for none.
  const src = v.cover ? coverUrl(v) : v.poster && media(v.id, v.poster);
  return (
    <section
      className="film-to-be"
      aria-label={title}
      style={
        {
          '--shape': skyline(withRoom(v.outline)),
          '--shape-low': skyline(v.outline, 0.45),
        } as CSSProperties
      }
    >
      <Picture key={src} src={src} />
      <div className="film-words">
        <h2 className="display">{title}</h2>
        {children}
      </div>
    </section>
  );
}
