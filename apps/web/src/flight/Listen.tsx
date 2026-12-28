import { useRef, useState } from 'react';
import { Key } from '../shared/ui';

/** Plays a short sound, and stops it: a line of a script is over before a player's slider is of use. */
export function Listen({ what, src }: { what: string; src: string }) {
  const sound = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<'still' | 'playing' | 'failed'>('still');
  const playing = state === 'playing';
  const still = () => {
    setState((s) => (s === 'failed' ? s : 'still'));
  };
  return (
    <>
      <Key
        icon={playing ? 'stop' : 'play'}
        aria-label={`${playing ? 'Stop' : 'Listen to'} ${what}`}
        onClick={() => {
          const a = sound.current;
          if (!a) return;
          if (playing) {
            a.pause();
            return;
          }
          // One at a time.
          for (const other of document.querySelectorAll('audio')) if (other !== a) other.pause();
          a.currentTime = 0;
          setState('playing');
          a.play().catch((e: unknown) => {
            // Stopped before it began is no failure.
            if (!(e instanceof DOMException && e.name === 'AbortError')) setState('failed');
          });
        }}
      >
        {playing ? 'Stop' : 'Listen'}
      </Key>
      {state === 'failed' && <span role="alert">It can’t be played.</span>}
      {/* The words it speaks are in the field above it. */}
      <audio ref={sound} src={src} preload="none" onPause={still} onEnded={still} />
    </>
  );
}
