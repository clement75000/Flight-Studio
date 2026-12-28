import { useEffect, useRef, useState } from 'react';
import { tuneAt, type Tune } from '@flight-studio/core';
import { media } from '../shared/api';
import type { Player } from './player';

/** How loud the footage is beside music in front: 7 dB below, as in the mix. */
export const UNDER_MUSIC = 0.45;
/** The music fades with the end of the video. */
const FADE = 3;
/** Further apart than this, in seconds, the music goes to where the picture is. Smaller steps would be heard. */
const APART = 0.4;

/** Plays the music of a video beside its preview. */
export function PreviewMusic({ id, tune, p }: { id: string; tune: Tune; p: Player }) {
  const sound = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const src = media(id, tune.file);
  const at = p.where.kind === 'film' ? p.where.at : 0;
  useEffect(() => {
    const a = sound.current;
    if (!a) return;
    const to = tuneAt(tune, at, p.seconds, a.duration).at;
    if (Math.abs(a.currentTime - to) > APART) a.currentTime = to;
    a.volume = Math.max(0, Math.min(1, (p.seconds - at) / FADE));
  }, [tune, at, p.seconds, p.playing]);
  useEffect(() => {
    const a = sound.current;
    if (!a || !p.playing) return;
    a.play().then(
      () => {
        setFailed(false);
      },
      (e: unknown) => {
        // Paused before it began is no failure.
        if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true);
      },
    );
    return () => {
      a.pause();
    };
  }, [p.playing, src]);
  return (
    <>
      <audio ref={sound} src={src} preload="auto" loop />
      {failed && <p role="alert">The music can’t be played here. The video still has it.</p>}
    </>
  );
}
