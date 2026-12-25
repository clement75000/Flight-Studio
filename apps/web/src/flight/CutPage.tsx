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
import { isOn, useJob } from '../shared/api';
import { clock } from '../shared/format';
import { Key, Trouble } from '../shared/ui';
import { AddClip } from './AddClip';
import { Assistant } from './Assistant';
import { FirstCut } from './FirstCut';
import { useView } from './FlightFrame';
import { Inspector } from './Inspector';
import { BroughtNote, OriginOffer } from './OriginCut';
import { useCutPlayer, type Player } from './player';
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
function useKeys(v: FlightView, cut: Cut, p: Player) {
  const { edit, undo, redo, select, selected } = useEditor.getState();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        el.closest('input:not([type=range]), textarea, select, summary, .chat-dock, .chat-menu') ||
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
      const act: Record<string, () => void> = {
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
          if (e.altKey) edit((c) => moveBy(c, chosen, -1));
          else jump(e.shiftKey ? -5 : -1);
        },
        ArrowRight: () => {
          if (e.altKey) edit((c) => moveBy(c, chosen, 1));
          else jump(e.shiftKey ? 5 : 1);
        },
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
      const f = act[key];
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
  const p = useCutPlayer(v.id, cut);
  useKeys(v, cut, p);
  const { cut: past, save, error, undo, redo, takeTheirs, pane, show } = useEditor();
  const problems = checkCut(
    cut,
    Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds])),
    v.best,
  );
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
      <BroughtNote v={v} cut={cut} problems={problems} p={p} />
      <div className="room-top">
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
              {p.where.kind === 'film' ? (
                <>
                  {clock(p.where.at)} of {clock(cutSeconds(cut))}
                </>
              ) : (
                <>Raw footage {clock(p.where.at)}</>
              )}
            </span>
            <span className="grow" />
            <Key
              className="edit"
              disabled={!p.current}
              onClick={() => {
                useEditor.getState().edit((c) => split(c, p.current?.id ?? '', p.take.at));
              }}
            >
              Split here
            </Key>
            <Key className="edit" disabled={!past?.past.length} onClick={undo}>
              Undo
            </Key>
            <Key className="edit" disabled={!past?.future.length} onClick={redo}>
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
        <div className="side" data-pane={pane}>
          <div className="tabs" role="group" aria-label="Side panel">
            <button
              type="button"
              aria-pressed={pane === 'clip'}
              onClick={() => {
                show('clip');
              }}
            >
              This clip
            </button>
            <button
              type="button"
              aria-pressed={pane === 'editor'}
              onClick={() => {
                show('editor');
              }}
            >
              Your editor
            </button>
          </div>
          <div className="pane">
            {p.where.kind === 'raw' ? (
              <AddClip key={p.where.seg} v={v} p={p} at={p.where} />
            ) : (
              <Inspector v={v} cut={cut} p={p} problems={problems} />
            )}
            <Assistant v={v} cut={cut} p={p} />
          </div>
        </div>
      </div>
      <Timeline v={v} cut={cut} p={p} problems={problems} />
    </div>
  );
}
