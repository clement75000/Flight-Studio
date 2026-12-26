import { useEffect, useState } from 'react';

/** Seconds before its end at which the film starts over: a phone sleeps through one that loops by itself. */
const BEFORE_END = 5;

/**
 * Keeps this device's screen on until the answer is called. Browsers have a way for it, but not for a page that
 * comes over plain HTTP, as it does on a paired phone. Those keep the screen on while a film with sound plays, so
 * there a tiny silent one does. A film may only start after a touch: `asks` says whether it waits for one.
 */
export function keepAwake(asks: (touch: boolean) => void): () => void {
  let over = false;
  let asking = false;
  let lock: WakeLockSentinel | null = null;
  let film: HTMLVideoElement | null = null;

  const play = async () => {
    if (!film) {
      film = document.createElement('video');
      film.src = '/awake.mp4';
      film.playsInline = true;
      film.addEventListener('timeupdate', () => {
        if (film && film.currentTime > film.duration - BEFORE_END) film.currentTime = 0;
      });
    }
    try {
      await film.play();
      if (!over) asks(false);
    } catch (e) {
      // Any other reason is not helped by a touch.
      if (!over) asks(e instanceof DOMException && e.name === 'NotAllowedError');
    }
  };
  const start = async () => {
    if (over || asking || document.visibilityState !== 'visible' || (lock && !lock.released))
      return;
    if (!('wakeLock' in navigator)) {
      if (!film || film.paused) await play();
      return;
    }
    // One at a time: a second lock would never be given back.
    asking = true;
    try {
      const got = await navigator.wakeLock.request('screen');
      if (over) void got.release();
      else lock = got;
    } catch {
      /* the battery is low: the screen does as the device wants */
    } finally {
      asking = false;
    }
  };
  const again = () => {
    void start();
  };
  // Both end when the page is left for a moment.
  document.addEventListener('visibilitychange', again);
  document.addEventListener('click', again);
  void start();
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', again);
    document.removeEventListener('click', again);
    void lock?.release();
    film?.pause();
    film?.removeAttribute('src');
    film?.load();
  };
}

/** Keeps the screen on while `on`. True when the page has to be touched once for it. */
export function useAwake(on: boolean): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => (on ? keepAwake(setTouch) : undefined), [on]);
  return on && touch;
}
