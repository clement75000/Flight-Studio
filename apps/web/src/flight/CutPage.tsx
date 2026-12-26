import { useEffect } from 'react';
import {
  checkCut,
  cutSeconds,
  moveBy,
  removeClip,
  split,
  trim,
  type Cut,
  type FlightView,
} from '@flight-studio/core';
import { usePanel } from '../chat/state';
import { flightUrl, isOn, post, useJob } from '../shared/api';
import { clock } from '../shared/format';
import { Key, Trouble } from '../shared/ui';
import { useMedia } from '../shared/use-media';
import { AddRow, ClipRow } from './ClipRow';
import { FirstCut } from './FirstCut';
import { useView } from './FlightFrame';
import { Inspector } from './Inspector';
import { BroughtNote, OriginOffer } from './OriginCut';
import { useCutPlayer, type Player } from './player';
import { reached, useReview, type Side } from './review';
import { Screen } from './Screen';
import { Timeline } from './Timeline';
import { useEditor } from './editor';

export function CutPage() {
  const v = useView();
  const sync = useEditor((s) => s.sync);
  const flush = useEditor((s) => s.flush);
  const cut = useEditor((s) => (s.id === v.id ? s.cut?.now : undefined));
  const making = isOn(useJob(v.id, 'cut'));
  useEffect(() => {
    sync(v);
  }, [sync, v]);
  useEffect(() => {
    const leave = () => {
      if (document.visibilityState === 'hidden') void flush(true);
    };
    document.addEventListener('visibilitychange', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      void flush();
    };
  }, [flush]);
  const { id, fresh } = v;
  useEffect(() => {
    if (fresh && cut) void post(`${flightUrl(id)}/seen`).catch(() => {});
  }, [id, fresh, cut]);
  if (!v.takes.length || v.takes.some((t) => !t.ready))
    return (
      <div className="empty">
        <p>
          {v.freed
            ? 'Your cut is safe. It opens again once the editing files are made.'
            : v.cut
              ? 'The cut is here. It opens when the footage is prepared.'
              : 'The cut starts when the footage is prepared.'}
        </p>
      </div>
    );
  if (!cut)
    return making ? (
      <div className="empty">
        <h2>Claude is making your first cut</h2>
        <p>
          It looks at the flight, chooses the clips, and the edit engine checks them. You can leave
          this page.
        </p>
      </div>
    ) : v.cut ? null : (
      <div className="page narrow">
        <OriginOffer v={v} />
        <FirstCut v={v} />
      </div>
    );
  return <Room v={v} cut={cut} />;
}

/** Keys that work anywhere in the cutting room, except while typing. */
function useKeys(v: FlightView, cut: Cut, p: Player, locked: boolean) {
  const { edit, undo, redo, select, selected } = useEditor.getState();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        el.closest('input:not([type=range]), textarea, select, summary, .claude') ||
        (e.key === ' ' && el.closest('button, a'))
      )
        return;
      const chosen = useEditor.getState().selected;
      const clip = cut.clips.find((c) => c.id === chosen);
      const length = v.takes.find((t) => t.seg === clip?.seg)?.seconds;
      const here = p.current?.id === chosen ? p.take.at : null;
      const jump = (d: number) => {
        p.pause();
        p.show({ ...p.where, at: Math.max(0, p.where.at + d) });
      };
      const play: Record<string, () => void> = {
        ' ': () => {
          if (p.playing) p.pause();
          else p.play();
        },
        k: p.pause,
        l: () => {
          p.play(p.playing ? 2 : 1);
        },
        j: () => {
          jump(-5);
        },
        ArrowLeft: () => {
          if (!e.altKey) jump(e.shiftKey ? -5 : -1);
          else if (!locked) edit((c) => moveBy(c, chosen, -1));
        },
        ArrowRight: () => {
          if (!e.altKey) jump(e.shiftKey ? 5 : 1);
          else if (!locked) edit((c) => moveBy(c, chosen, 1));
        },
      };
      const change: Record<string, () => void> = {
        i: () => {
          if (clip && here !== null) edit((c) => trim(c, clip.id, 'in', here, length));
        },
        o: () => {
          if (clip && here !== null) edit((c) => trim(c, clip.id, 'out', here, length));
        },
        s: () => {
          if (p.current) edit((c) => split(c, p.current?.id ?? '', p.take.at));
        },
        Delete: () => {
          if (clip) {
            edit((c) => removeClip(c, clip.id));
            select('intro');
          }
        },
        z: () => {
          if (e.ctrlKey || e.metaKey) {
            if (e.shiftKey) redo();
            else undo();
          }
        },
        y: () => {
          if (e.ctrlKey || e.metaKey) redo();
        },
      };
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // The film with Claude's changes is only for watching.
      const f = play[key] ?? (locked ? undefined : change[key]);
      if (!f || ((e.ctrlKey || e.metaKey) && !['z', 'y'].includes(key))) return;
      e.preventDefault();
      f();
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
    };
  });
  return selected;
}

function Room({ v, cut }: { v: FlightView; cut: Cut }) {
  const { side, goal, waiting, turn } = useReview(v);
  const after = side === 'after' && waiting !== null;
  const film = after ? waiting.after : cut;
  const p = useCutPlayer(v.id, film);
  useKeys(v, cut, p, after);
  const { cut: past, save, error, undo, redo, takeTheirs, more, select } = useEditor();
  const claude = usePanel(v.id);
  // Beside a picture held back by the window's height there is room to spare: unasked, it opens only there.
  const spare = useMedia(claude.on ? '(min-width: 1400px)' : '(min-width: 1024px)');
  const problems = checkCut(
    cut,
    Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds])),
    v.best,
  );
  // The panel asks for a clip, or the other film is chosen: the room goes there once it plays that film.
  useEffect(() => {
    if (!goal) return;
    const at = p.placed.find((c) => c.id === goal.clip);
    if (at) {
      select(goal.clip);
      p.pause();
      p.show({ kind: 'film', at: Math.min(at.to - 0.05, at.from + goal.into) });
    }
    reached();
  });
  const change = (to: Side) => {
    if (to === side) return;
    const here = p.current;
    turn(to, here && { clip: here.id, into: p.where.at - here.from });
  };
  const raw = p.where.kind === 'raw' ? p.where : null;
  const open = (more ?? spare) && !after && !raw;
  const count = waiting?.proposal.ops.length ?? 0;
  return (
    <div className="room">
      {save === 'conflict' && (
        <Trouble
          action={
            <Key
              onClick={() => {
                void takeTheirs();
              }}
            >
              Load that cut
            </Key>
          }
        >
          The cut was changed somewhere else, so yours is not saved. Load the other one to go on.
        </Trouble>
      )}
      {save === 'failed' && (
        <Trouble
          action={
            <Key
              onClick={() => {
                void useEditor.getState().flush();
              }}
            >
              Save again
            </Key>
          }
        >
          Your last change is not saved. {error}
        </Trouble>
      )}
      <BroughtNote v={v} cut={cut} problems={problems} />
      <div className={`room-top ${open ? 'open' : ''}`}>
        <div className="viewer">
          <Screen v={v} p={p} />
          <div className="transport">
            <Key
              look="main"
              onClick={() => {
                if (p.playing) p.pause();
                else p.play();
              }}
            >
              {p.playing ? 'Pause' : 'Play'}
            </Key>
            <span className="time">
              {raw ? (
                <>Raw footage {clock(raw.at)}</>
              ) : (
                <>
                  {clock(p.where.at)} of {clock(cutSeconds(film))}
                </>
              )}
            </span>
            {raw && (
              <Key
                look="quiet"
                onClick={() => {
                  p.show({ kind: 'film', at: 0 });
                }}
              >
                Back to the film
              </Key>
            )}
            {waiting && !raw && (
              <div className="tabs sides" role="group" aria-label="Which film plays">
                <button
                  type="button"
                  aria-pressed={!after}
                  onClick={() => {
                    change('before');
                  }}
                >
                  Before
                </button>
                <button
                  type="button"
                  className="yellow"
                  aria-pressed={after}
                  onClick={() => {
                    change('after');
                  }}
                >
                  After
                </button>
              </div>
            )}
            <span className="grow" />
            <Key
              className="edit"
              disabled={!p.current || after}
              onClick={() => {
                useEditor.getState().edit((c) => split(c, p.current?.id ?? '', p.take.at));
              }}
            >
              Split
            </Key>
            <Key className="edit" disabled={!past?.past.length || after} onClick={undo}>
              Undo
            </Key>
            <Key className="edit" disabled={!past?.future.length || after} onClick={redo}>
              Redo
            </Key>
            <span className="quiet saved" role="status">
              {save === 'saved'
                ? 'Saved'
                : save === 'saving' || save === 'waiting'
                  ? 'Saving'
                  : 'Not saved'}
            </span>
          </div>
        </div>
        {after ? (
          <div className="clip-row">
            <p className="clip-what">
              <strong>With Claude’s changes, in yellow.</strong>
              <span className="quiet">To edit, go back to Before.</span>
            </p>
          </div>
        ) : raw ? (
          <AddRow key={raw.seg} v={v} p={p} at={raw} />
        ) : (
          <ClipRow v={v} cut={cut} p={p} problems={problems} more={open} />
        )}
        {open && (
          <div className="side" id="clip-more">
            <Inspector v={v} cut={cut} problems={problems} />
          </div>
        )}
      </div>
      <Timeline
        v={v}
        cut={film}
        p={p}
        problems={after ? [] : problems}
        changed={waiting?.changed[after ? 'after' : 'before'] ?? NONE}
        locked={after}
      />
      {count > 0 && !claude.on && (
        <div className="waiting">
          <strong className="grow">
            {count === 1 ? '1 change waits' : `${count} changes wait`}
          </strong>
          <Key
            look="pencil"
            onClick={() => {
              claude.show(true);
            }}
          >
            Look
          </Key>
        </div>
      )}
    </div>
  );
}
const NONE: ReadonlySet<string> = new Set();
