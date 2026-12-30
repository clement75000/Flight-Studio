import { useState } from 'react';

/** A picture under the flight's altitude. One that is not there, or can't be read, leaves its shape. */
export function Picture({
  src,
  shape,
  until,
}: {
  src: string | null;
  shape?: string;
  /** Shown while the picture itself is on its way: the first time, it is still to be made. */
  until?: string | null;
}) {
  const [lost, setLost] = useState(false);
  return (
    <span className="flight-picture" style={shape ? { clipPath: shape } : undefined}>
      {src && !lost ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          style={until ? { backgroundImage: `url("${until}")` } : undefined}
          onError={() => {
            setLost(true);
          }}
        />
      ) : (
        <span className="no-poster">{src ? 'No picture' : 'No picture yet'}</span>
      )}
    </span>
  );
}
