import { useEffect, useState, useSyncExternalStore } from 'react';
import { FullIcon, LeaveFullIcon } from './icons';

// F11 is the browser's own full screen: only this query knows of it.
const whole = window.matchMedia('(display-mode: fullscreen)');
const isFull = () => document.fullscreenElement !== null || whole.matches;
const follow = (tell: () => void) => {
  document.addEventListener('fullscreenchange', tell);
  whole.addEventListener('change', tell);
  return () => {
    document.removeEventListener('fullscreenchange', tell);
    whole.removeEventListener('change', tell);
  };
};
/** Changes it, or says why not. */
async function change(): Promise<string> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (whole.matches) return 'Press F11 to leave full screen';
    else await document.documentElement.requestFullscreen();
    return '';
  } catch {
    return 'The browser did not allow it. Try F11';
  }
}

/** Fills the screen with the app. Not there where the browser can't, as on an iPhone. */
export function FullScreenButton() {
  const full = useSyncExternalStore(follow, isFull);
  const [told, setTold] = useState('');
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (!document.fullscreenEnabled) return;
      e.preventDefault();
      void change().then(setTold);
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
    };
  }, []);
  useEffect(() => {
    if (!told) return;
    const t = setTimeout(() => {
      setTold('');
    }, 5000);
    return () => {
      clearTimeout(t);
    };
  }, [told]);
  if (!document.fullscreenEnabled) return null;
  const name = full ? 'Leave full screen' : 'Full screen';
  return (
    <div className="full-screen">
      <button
        type="button"
        className="bar-key"
        aria-label={name}
        aria-keyshortcuts="Alt+Enter"
        title={`${name} (Alt+Enter)`}
        onClick={() => {
          void change().then(setTold);
        }}
      >
        {full ? <LeaveFullIcon /> : <FullIcon />}
      </button>
      <span role="status" className={told ? 'pop tip' : 'only-spoken'}>
        {told}
      </span>
    </div>
  );
}
