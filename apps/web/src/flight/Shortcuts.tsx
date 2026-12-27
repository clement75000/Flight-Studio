import { useEffect, useRef } from 'react';
import { Key } from '../shared/ui';

const LIST: readonly { title: string; rows: readonly (readonly [string[], string])[] }[] = [
  {
    title: 'Watch',
    rows: [
      [['Space'], 'Play or pause'],
      [['J', 'K', 'L'], 'Back 5 s, pause, play. L again is twice as fast'],
      [['←', '→'], 'One second. With Shift, five'],
      [['↑', '↓'], 'The clip before or after'],
    ],
  },
  {
    title: 'Edit the clip on the picture',
    rows: [
      [['I', 'O'], 'Start or end it here'],
      [['S'], 'Split it here'],
      [['Alt + ←', '→'], 'Move it earlier or later'],
      [['Delete'], 'Remove it'],
      [['Ctrl + Z', 'Y'], 'Undo, redo'],
    ],
  },
  {
    title: 'In the timeline',
    rows: [
      [['Drag an edge'], 'Make the chosen clip shorter or longer'],
      [['Drag the clip'], 'Put it somewhere else'],
    ],
  },
];

/** What the keyboard and the mouse can do here. `?` opens it too. */
export function Shortcuts({ open, set }: { open: boolean; set: (open: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement;
    list.current?.focus();
    const press = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) set(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== '?') return;
      e.preventDefault();
      e.stopPropagation();
      set(false);
      if (from instanceof HTMLElement) from.focus();
    };
    document.addEventListener('pointerdown', press);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', press);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, set]);
  return (
    <div className="shortcuts" ref={box}>
      <Key
        icon="keyboard"
        aria-expanded={open}
        aria-controls={open ? 'shortcuts' : undefined}
        aria-keyshortcuts="?"
        title="Shortcuts (?)"
        onClick={() => {
          set(!open);
        }}
      >
        Shortcuts
      </Key>
      {open && (
        <section ref={list} id="shortcuts" className="pop" aria-label="Shortcuts" tabIndex={-1}>
          {LIST.map((g) => (
            <div key={g.title}>
              <h3>{g.title}</h3>
              <dl>
                {g.rows.map(([keys, does]) => (
                  <div key={does}>
                    <dt>
                      {keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dt>
                    <dd>{does}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
