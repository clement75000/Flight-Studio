import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { checkCut, type Cut, type FlightView } from '@flight-studio/core';
import { usePanel } from '../chat/state';
import { isOn, useAppState, useDo, useJob, useSeen } from '../shared/api';
import { clock } from '../shared/format';
import { useSlots } from '../shared/slots';
import { errorText, Key, Trouble } from '../shared/ui';
import { useMedia } from '../shared/use-media';
import { AddRow, ClipRow } from './ClipRow';
import { useEditor } from './editor';
import { useEdits, type Edits } from './edits';
import { FirstCut } from './FirstCut';
import { useView } from './FlightFrame';
import { Inspector } from './Inspector';
import { nameIn } from './names';
import { BroughtNote, OriginOffer } from './OriginCut';
import { useDrawnPages } from './pages';
import { clipAt, useCutPlayer, type Player } from './player';
import { reached, useReview, type Side } from './review';
import { Screen } from './Screen';
import { Timeline } from './Timeline';
import { useKeys } from './use-keys';
import { Icon } from '../shared/Icon';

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
      if (document.visibilityState === 'hidden') void flush({ leaving: true });
    };
    document.addEventListener('visibilitychange', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      void flush();
    };
  }, [flush]);
  useSeen(v, cut !== null);
  if (!v.takes.length || v.takes.some((t) => !t.ready)) return <NotReady v={v} />;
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

/** The footage is not ready to be cut: what happens to it now, or the one way to go on. */
function NotReady({ v }: { v: FlightView }) {
  const prepare = useDo(v.id);
  const asked = isOn(useJob(v.id, 'prepare'));
  const brought = isOn(useJob(v.id, 'import'));
  const r = useAppState().data?.recording;
  if (r?.flight === v.id && ['starting', 'recording', 'finishing'].includes(r.state))
    return (
      <div className="empty">
        <h2>This flight is being recorded</h2>
        <p>The cut waits until the recording has ended.</p>
        <Link className="key main" to="/record">
          <Icon name="record" />
          Go to the recording
        </Link>
      </div>
    );
  if (!v.takes.length)
    return (
      <div className="empty">
        <h2>Nothing is recorded here yet</h2>
        <p>Once you have flown, the film is cut here from what was recorded.</p>
        <Link className="key main" to={`/record?flight=${encodeURIComponent(v.id)}`}>
          <Icon name="record" />
          Record a take
        </Link>
      </div>
    );
  // The line above the page has the key that makes them again.
  if (v.freed)
    return (
      <div className="empty">
        <h2>The editing files were removed to free space</h2>
        <p>Your cut is safe. It opens again once they are made.</p>
      </div>
    );
  const on = asked || brought;
  const then = v.cut ? 'The cut opens after that.' : 'The cut starts after that.';
  return (
    <div className="empty">
      <h2>{on ? 'The footage is being prepared' : 'The footage is not prepared yet'}</h2>
      <p>{on ? `${then} You can leave this page.` : then}</p>
      {!on && (
        <Key
          icon="film"
          look="main"
          disabled={prepare.isPending}
          onClick={() => {
            prepare.mutate({ kind: 'prepare' });
          }}
        >
          Prepare the footage
        </Key>
      )}
      {prepare.error && <Trouble>{errorText(prepare.error)}</Trouble>}
    </div>
  );
}

const NONE: ReadonlySet<string> = new Set();
function Room({ v, cut }: { v: FlightView; cut: Cut }) {
  useDrawnPages(v);
  const { side, goal, waiting, turn } = useReview(v);
  const after = side === 'after' && waiting !== null;
  const film = after ? waiting.after : cut;
  const p = useCutPlayer(v, film);
  const e = useEdits(v, cut, p, after);
  const [help, setHelp] = useState(false);
  useKeys(p, e, () => {
    setHelp(true);
  });
  const { more, select, selected } = useEditor();
  const claude = usePanel(v.id);
  const { under } = useSlots();
  // Beside a picture held back by the window's height there is room to spare: unasked, it opens only there.
  const spare = useMedia(
    claude.on
      ? '(min-width: 1400px), (min-width: 1280px) and (max-height: 760px)'
      : '(min-width: 1024px)',
  );
  const problems = useMemo(
    () => checkCut(cut, Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds])), v.best),
    [cut, v.takes, v.best],
  );
  // The clip on the picture is the one that is edited. While it plays nothing changes under the hand.
  const shown = p.where.kind === 'film' ? clipAt(p.placed, p.where.at, selected)?.id : undefined;
  useEffect(() => {
    if (shown && shown !== selected && (!p.playing || !p.placed.some((c) => c.id === selected)))
      select(shown);
  }, [shown, selected, select, p.playing, p.placed]);
  // The panel asks for a clip, or the other film is chosen: the room goes there once it plays that film.
  useEffect(() => {
    if (!goal) return;
    const at = p.placed.find((c) => c.id === goal.clip);
    if (at) {
      select(goal.clip);
      p.pause();
      p.show({ kind: 'film', at: Math.max(at.from, Math.min(at.to - 0.05, at.from + goal.into)) });
    }
    reached();
  });
  const change = (to: Side) => {
    if (to === side) return;
    const here = p.current;
    turn(to, here && { clip: here.id, into: p.where.at - here.from });
  };
  const raw = p.where.kind === 'raw';
  const open = (more ?? spare) && !after && !raw;
  const count = waiting?.proposal.ops.length ?? 0;
  const timeline = (
    <Timeline
      v={v}
      cut={film}
      p={p}
      e={e}
      problems={after ? [] : problems}
      changed={waiting?.changed[after ? 'after' : 'before'] ?? NONE}
      help={help}
      setHelp={setHelp}
    />
  );
  return (
    <div className="room">
      <NotSaved />
      <BroughtNote v={v} cut={cut} problems={problems} />
      <div className={`room-top ${open ? 'open' : ''}`}>
        <div className="viewer">
          <Screen v={v} cut={film} p={p} said={e.said} />
          <Transport
            p={p}
            e={e}
            total={p.seconds}
            side={after ? 'after' : 'before'}
            change={waiting && change}
          />
          <p className="now">
            <strong>{shown ? nameIn(v, film, shown) : 'Raw footage'}</strong>
          </p>
        </div>
        {after ? (
          <div className="clip-row">
            <p className="clip-what">
              <strong>With Claude’s changes, in yellow.</strong>
              <span className="quiet">To edit, go back to Before.</span>
            </p>
          </div>
        ) : raw ? (
          <AddRow v={v} e={e} />
        ) : (
          <ClipRow v={v} cut={cut} e={e} problems={problems} more={open} />
        )}
        {open && (
          <div className="side" id="clip-more">
            <Inspector
              v={v}
              cut={cut}
              problems={problems}
              leftOut={p.placed.some((c) => c.id === selected && !c.parts.length)}
              p={p}
              say={e.say}
              move={e.move}
              remove={e.remove}
            />
          </div>
        )}
      </div>
      {/* Where Claude has its place beside the page, the timeline goes on under both. */}
      {claude.place === 'side' && under ? createPortal(timeline, under) : timeline}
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

/** Why the cut is not saved, and what to do. Nothing done here is lost by it. */
function NotSaved() {
  const { save, error, flush, takeTheirs } = useEditor();
  if (save === 'conflict')
    return (
      <Trouble
        action={
          <Key
            onClick={() => {
              void takeTheirs();
            }}
          >
            Load the other cut
          </Key>
        }
      >
        <p>
          The cut was changed somewhere else, so your last changes are not saved. Load the other cut
          to go on. Undo then brings yours back.
        </p>
        {error && <p>{error}</p>}
      </Trouble>
    );
  if (save === 'failed')
    return (
      <Trouble
        action={
          <Key
            icon="refresh"
            onClick={() => {
              void flush();
            }}
          >
            Save again
          </Key>
        }
      >
        Your last change is not saved. {error}
      </Trouble>
    );
  return null;
}

/** Under the picture: play it, which film plays, and the edits at the place it shows. */
function Transport({
  p,
  e,
  total,
  side,
  change,
}: {
  p: Player;
  e: Edits;
  total: number;
  side: Side;
  /** Null when there is only one film. */
  change: ((to: Side) => void) | null;
}) {
  const { cut: past, save } = useEditor();
  const raw = p.where.kind === 'raw';
  return (
    <div className="transport">
      <Key
        icon={p.playing ? 'pause' : 'play'}
        className="play"
        {...(raw ? {} : { look: 'main' })}
        title={p.playing ? 'Pause (Space)' : 'Play (Space)'}
        onClick={() => {
          if (p.playing) p.pause();
          else p.play();
        }}
      >
        {p.playing ? 'Pause' : 'Play'}
      </Key>
      <span className="time">
        {raw ? (
          <>Raw footage {clock(p.where.at)}</>
        ) : (
          <>
            {clock(p.where.at)} of {clock(total)}
          </>
        )}
      </span>
      {raw && (
        <Key look="quiet" onClick={e.back}>
          Back to the film
        </Key>
      )}
      {change && !raw && (
        <div className="tabs sides" role="group" aria-label="Which film plays">
          <button
            type="button"
            aria-pressed={side === 'before'}
            onClick={() => {
              change('before');
            }}
          >
            Before
          </button>
          <button
            type="button"
            className="yellow"
            aria-pressed={side === 'after'}
            onClick={() => {
              change('after');
            }}
          >
            After
          </button>
        </div>
      )}
      <span className="grow" />
      {!raw && (
        <Key
          icon="scissors"
          className="edit"
          title="Split here (S)"
          aria-keyshortcuts="S"
          disabled={e.locked}
          onClick={e.split}
        >
          Split
        </Key>
      )}
      <Key
        icon="undo"
        className="edit"
        title="Undo (Ctrl + Z)"
        aria-keyshortcuts="Control+Z"
        disabled={!past?.past.length || e.locked}
        onClick={e.undo}
      >
        Undo
      </Key>
      <Key
        icon="redo"
        className="edit"
        title="Redo (Ctrl + Y)"
        aria-keyshortcuts="Control+Y"
        disabled={!past?.future.length || e.locked}
        onClick={e.redo}
      >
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
  );
}
