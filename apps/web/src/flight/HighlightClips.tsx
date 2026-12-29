import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  hasScreen,
  moveBy,
  patchClip,
  removeClip,
  screenSeconds,
  shotsOf,
  type Bookend,
  type Cut,
  type FlightView,
  type ShotRange,
} from '@flight-studio/core';
import { clock } from '../shared/format';
import { Key } from '../shared/ui';
import { shotsIn } from './Ends';
import { Still } from './Framed';
import { Seconds } from './Place';
import { TextField } from './TextField';

/** The clips of the highlight. Pressing one shows it in the picture, and opens what can be changed about it. */
export function HighlightClips({
  v,
  cut,
  on,
  locked,
  changed,
  set,
  show,
}: {
  v: FlightView;
  cut: Cut;
  /** Only to look at: these are not the user's clips, but what Claude would make of them. */
  locked: boolean;
  /** The clips that Claude's changes are about. */
  changed: ReadonlySet<string> | undefined;
  /** The clip in the picture. */
  on: string | undefined;
  set: (to: Cut) => void;
  show: (id: string) => void;
}) {
  const [open, setOpen] = useState('');
  const row = (id: string) => ({
    v,
    on: on === id,
    open: !locked && open === id,
    locked,
    pencil: changed?.has(id) ?? false,
    press: () => {
      if (!locked) setOpen(open === id ? '' : id);
      show(id);
    },
  });
  const end = (which: 'intro' | 'outro', name: string) => {
    const to = (next: Partial<Bookend>) => {
      set({ ...cut, [which]: { ...cut[which], ...next } });
    };
    return (
      <Clip
        {...row(which)}
        name={name}
        c={cut[which]}
        needed
        set={to}
        {...(hasScreen(cut[which], which)
          ? {
              screen: {
                says: shotsIn(cut, which),
                seconds: screenSeconds(cut, which),
                first: shotsOf(cut, which)[0],
                plain: () => {
                  const { screen: _screen, ...plain } = cut[which];
                  set({ ...cut, [which]: plain });
                },
              },
            }
          : {})}
      />
    );
  };
  return (
    <ol className="pick-list" aria-label="Clips of the highlight">
      {end('intro', 'Opening')}
      {cut.clips.map((c, i) => (
        <Clip
          key={c.id}
          {...row(c.id)}
          name={`Clip ${i + 1}`}
          c={c}
          set={(to) => {
            set(patchClip(cut, c.id, to));
          }}
        >
          {i > 0 && (
            <Key
              aria-label={`Move clip ${i + 1} earlier`}
              onClick={() => {
                set(moveBy(cut, c.id, -1));
              }}
            >
              Earlier
            </Key>
          )}
          {cut.clips.length > 1 && (
            <Key
              look="quiet"
              aria-label={`Leave out clip ${i + 1}`}
              onClick={() => {
                set(removeClip(cut, c.id));
              }}
            >
              Leave out
            </Key>
          )}
        </Clip>
      ))}
      {end('outro', 'Ending')}
    </ol>
  );
}

function Clip({
  v,
  name,
  c,
  on,
  open,
  locked,
  pencil,
  press,
  needed = false,
  screen,
  set,
  children,
}: {
  v: FlightView;
  name: string;
  c: {
    seg: string;
    in: number;
    out: number;
    title?: string | undefined;
    sub?: string | undefined;
    why?: string | undefined;
  };
  on: boolean;
  open: boolean;
  locked: boolean;
  /** Claude would change it. */
  pencil: boolean;
  press: () => void;
  /** It can't be without a title. */
  needed?: boolean;
  /** It has several shots and a page, in place of one shot. */
  screen?: { says: string; seconds: number; first: ShotRange | undefined; plain: () => void };
  set: (to: { in?: number; out?: number; title?: string; sub?: string }) => void;
  children?: ReactNode;
}) {
  const fields = useId();
  const still = screen?.first ?? c;
  const box = useRef<HTMLLIElement>(null);
  // What opens is seen whole, clear of the picture above it.
  useEffect(() => {
    if (open) box.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <li className={`pick ${pencil ? 'pencil' : ''}`} ref={box}>
      <button
        type="button"
        {...(locked ? {} : { 'aria-expanded': open })}
        aria-controls={open ? fields : undefined}
        aria-current={on}
        onClick={press}
      >
        <span className="frame-pick">
          <Still id={v.id} seg={still.seg} at={(still.in + still.out) / 2} />
        </span>
        <span className="pick-says">
          <span>
            <strong>{name}</strong>{' '}
            <span className="quiet time">{clock(screen?.seconds ?? c.out - c.in, true)}</span>
            {pencil && <span className="only-spoken">, changed by Claude</span>}
            {c.title && ' '}
            {c.title && <span className="pick-title">“{c.title}”</span>}
          </span>
          {(c.why || screen) && <span className="quiet">{c.why || `${screen?.says ?? ''}.`}</span>}
        </span>
      </button>
      {open && (
        <div className="stack" id={fields}>
          <TextField
            label={screen ? 'Title' : 'Title on the picture'}
            value={c.title ?? ''}
            max={80}
            needed={needed}
            set={(title) => {
              set({ title });
            }}
          />
          {screen ? (
            <>
              <TextField
                label="Line under it"
                value={c.sub ?? ''}
                max={120}
                set={(sub) => {
                  set({ sub });
                }}
              />
              <Key onClick={screen.plain}>Use one plain shot</Key>
            </>
          ) : (
            <div className="script-place">
              <Seconds
                label="Starts at, in seconds"
                value={c.in}
                max={Math.max(0, c.out - 1)}
                set={(s) => {
                  set({ in: s ?? 0 });
                }}
              />
              <Seconds
                label="Ends at, in seconds"
                value={c.out}
                max={v.takes.find((t) => t.seg === c.seg)?.seconds ?? c.out}
                set={(s) => {
                  if (s !== null) set({ out: s });
                }}
              />
            </div>
          )}
          {children && <div className="row">{children}</div>}
        </div>
      )}
    </li>
  );
}
