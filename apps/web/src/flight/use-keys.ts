import { useEffect, useRef } from 'react';
import type { Edits } from './edits';
import type { Player } from './player';

/** Keys that work anywhere in the cutting room, except while typing. `Shortcuts` lists them. */
export function useKeys(p: Player, e: Edits, help: () => void): void {
  /** The button pressed last with a pointer: it has the focus, but nobody went there with the keyboard. */
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    const press = (k: PointerEvent) => {
      pressed.current = k.target instanceof Element ? k.target.closest('button, a') : null;
    };
    window.addEventListener('pointerdown', press, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
    };
  }, []);
  useEffect(() => {
    const down = (k: KeyboardEvent) => {
      if (k.defaultPrevented || !(k.target instanceof HTMLElement)) return;
      const el = k.target;
      if (el.closest('input:not([type=range]), textarea, select, summary')) return;
      const claude = el.closest('.claude');
      // A button reached with Tab is pressed with Space. After a click, Space plays: the clip just chosen too.
      const button = el.closest('button, a');
      if (k.key === ' ' && button && !el.closest('.clip') && (claude ?? button !== pressed.current))
        return;
      const watch: Record<string, () => void> = {
        ' ': () => {
          if (p.playing) p.pause();
          else p.play();
        },
        k: p.pause,
        l: () => {
          p.play(p.playing ? 2 : 1);
        },
        j: () => {
          e.jump(-5);
        },
      };
      const room: Record<string, () => void> = {
        ArrowLeft: () => {
          if (k.altKey) e.move(-1);
          else e.jump(k.shiftKey ? -5 : -1);
        },
        ArrowRight: () => {
          if (k.altKey) e.move(1);
          else e.jump(k.shiftKey ? 5 : 1);
        },
        ArrowUp: () => {
          e.step(-1);
        },
        ArrowDown: () => {
          e.step(1);
        },
        i: () => {
          e.here('in');
        },
        o: () => {
          e.here('out');
        },
        s: e.split,
        Delete: () => {
          e.remove();
        },
        Backspace: () => {
          e.remove();
        },
        '?': help,
      };
      const undo: Record<string, () => void> = {
        z: k.shiftKey ? e.redo : e.undo,
        y: e.redo,
      };
      const key = k.key.length === 1 ? k.key.toLowerCase() : k.key;
      // In Claude's panel only what plays the film works, so a proposal is watched from there.
      const f =
        k.ctrlKey || k.metaKey
          ? claude
            ? undefined
            : undo[key]
          : (watch[key] ?? (claude ? undefined : room[key]));
      if (!f) return;
      k.preventDefault();
      f();
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
    };
  });
}
