import { useCallback, useEffect, useState } from 'react';
import {
  insertAfter,
  moveBy,
  nextId,
  removeClip,
  shotsOf,
  split,
  type Cut,
  type FlightView,
} from '@flight-studio/core';
import { useEditor } from './editor';
import { nameIn } from './names';
import { clipAt, type Player } from './player';
import { showClip } from './review';
import { clipOf, moveEdge, moves, type EdgeName } from './ruler';

/** A stretch of raw footage on its way into the film. What is not chosen follows the picture. */
interface Stretch {
  readonly seg: string;
  readonly from: number | null;
  readonly to: number | null;
}
export type Edits = ReturnType<typeof useEdits>;

/** How long a word about an edit stays on the picture. */
const SAID_MS = 4000;
const NO_PICTURE = 'This clip is not in the film, so it has no picture. Change its times instead.';
const quoted = (name: string) => `“${name}”`;

/**
 * Everything that can be done in the cutting room, once: the keys on the keyboard and those on the screen do the
 * same. Each shows its result in the picture and says what it did, or why it did nothing.
 */
export function useEdits(v: FlightView, cut: Cut, p: Player, locked: boolean) {
  const [said, setSaid] = useState({ text: '' });
  const say = useCallback((text: string) => {
    setSaid({ text });
  }, []);
  useEffect(() => {
    if (!said.text) return;
    const t = setTimeout(() => {
      setSaid({ text: '' });
    }, SAID_MS);
    return () => {
      clearTimeout(t);
    };
  }, [said]);

  const [chosen, setChosen] = useState<Stretch | null>(null);
  const raw = p.where.kind === 'raw' ? p.where : null;
  if (!raw && chosen) setChosen(null);

  const { edit, select } = useEditor.getState();
  const selected = useEditor((s) => s.selected);
  const name = (id: string) => nameIn(v, cut, id);
  const lengthOf = (seg: string) => v.takes.find((t) => t.seg === seg)?.seconds ?? Infinity;
  const total = p.placed.at(-1)?.to ?? 0;
  /** The clip an edit is about. */
  const now = p.where.kind === 'film' ? clipAt(p.placed, p.where.at, selected) : null;
  const on = now?.id ?? '';
  /** The film with Claude's changes is only for watching. */
  const free = () => {
    if (locked) say('This is the film with Claude’s changes. To edit, go back to Before.');
    return !locked;
  };
  const inFilm = () => {
    if (raw) say('This is raw footage. Go back to the film to change its clips.');
    return !raw && free();
  };

  const go = (at: number) => {
    p.pause();
    const to = Math.max(0, Math.min(total, at));
    p.show({ kind: 'film', at: to });
    const c = clipAt(p.placed, to);
    if (c) select(c.id);
  };
  const choose = (id: string) => {
    const c = p.placed.find((x) => x.id === id);
    if (!c) return;
    go(c.from);
    if (c.parts.length) return;
    select(id);
    say(
      'The film leaves this clip out: no shot in it lasts a second. Make it longer, or remove it.',
    );
  };
  const back = () => {
    choose(useEditor.getState().selected);
  };

  const edge = (id: string, side: EdgeName, to: number) => {
    const c = clipOf(cut, id);
    if (!c || !free()) return;
    if ((id === 'intro' || id === 'outro') && shotsOf(cut, id).length) {
      say('This has several shots. Change them under Edit clip.');
      return;
    }
    const next = moveEdge(cut, id, side, to, lengthOf(c.seg));
    // The picture shows the edge that moved, also when it can't go any further.
    if (clipOf(next, id)?.[side] === c[side])
      say(side === 'in' ? 'It can’t start there.' : 'It can’t end there.');
    else edit(() => next);
    showClip(id, side === 'in' ? 0 : Infinity);
  };

  const at = raw && chosen?.seg === raw.seg ? chosen : null;
  const stretch = (() => {
    if (!raw) return null;
    const length = lengthOf(raw.seg);
    const from = Math.min(at?.from ?? raw.at, Math.max(0, length - 1));
    const to = at?.to ?? (at?.from === undefined || at.from === null ? null : raw.at);
    return {
      seg: raw.seg,
      from: Math.round(from * 10) / 10,
      to: Math.round((to !== null && to > from + 1 ? to : Math.min(length, from + 8)) * 10) / 10,
    };
  })();

  return {
    said: said.text,
    say,
    locked,
    go,
    choose,
    back,
    stretch,
    name,
    jump: (by: number) => {
      if (!raw) {
        go(p.where.at + by);
        return;
      }
      p.pause();
      p.show({ ...raw, at: Math.max(0, Math.min(lengthOf(raw.seg) - 0.1, raw.at + by)) });
    },
    /** To the clip before or after. Within a clip, back is first to its start. */
    step: (by: -1 | 1) => {
      const c = now;
      if (!c) {
        back();
        return;
      }
      const i = p.placed.findIndex((x) => x.id === c.id);
      const next = p.placed[by < 0 && p.where.at - c.from > 1 ? i : i + by];
      if (next) choose(next.id);
      else say(by < 0 ? 'This is the start of the film.' : 'This is the last clip.');
    },
    edge,
    /** The clip starts, or ends, at what is on the picture. */
    here: (side: EdgeName) => {
      if (raw) {
        setChosen({
          seg: raw.seg,
          from: side === 'in' ? raw.at : (at?.from ?? null),
          to: side === 'out' ? raw.at : (at?.to ?? null),
        });
        return;
      }
      const c = now;
      if (!c) return;
      if (!c.parts.length) say(NO_PICTURE);
      else if (Math.abs(c.clip[side] - p.take.at) < 0.05)
        say(side === 'in' ? 'The clip starts here already.' : 'The clip ends here already.');
      else edge(c.id, side, p.take.at);
    },
    split: () => {
      const c = now;
      if (!c || !free()) return;
      if (!c.parts.length) {
        say(NO_PICTURE);
        return;
      }
      const next = split(cut, c.id, p.take.at);
      if (c.id === 'intro' || c.id === 'outro')
        say('The opening and the ending can’t be split. Go to a clip between them.');
      else if (next === cut) say('Go at least a second into the clip, then split it.');
      else {
        edit(() => next);
        say(`Split ${quoted(name(c.id))} in two.`);
      }
    },
    remove: (id = on) => {
      if (!inFilm()) return;
      const i = cut.clips.findIndex((c) => c.id === id);
      if (i < 0) {
        say('A film keeps its opening and its ending. Change their edges instead.');
        return;
      }
      edit((c) => removeClip(c, id));
      showClip(cut.clips[i + 1]?.id ?? cut.clips[i - 1]?.id ?? 'intro');
      say(`Removed ${quoted(name(id))}. Undo brings it back.`);
    },
    move: (by: -1 | 1, id = on) => {
      if (!inFilm()) return;
      const next = moveBy(cut, id, by);
      if (next === cut) {
        say(
          clipOf(cut, id) && !cut.clips.some((c) => c.id === id)
            ? 'The opening stays first and the ending last.'
            : `It is the ${by < 0 ? 'first' : 'last'} clip already.`,
        );
        return;
      }
      edit(() => next);
      showClip(id);
      say(`Now clip ${next.clips.findIndex((c) => c.id === id) + 1} of ${next.clips.length}.`);
    },
    /** Dropped after another clip. */
    place: (id: string, after: string) => {
      const c = cut.clips.find((x) => x.id === id);
      if (!c || !moves(cut, id, after) || !free()) return;
      const next = insertAfter(cut, c, after);
      edit(() => next);
      showClip(id);
      say(`Now clip ${next.clips.findIndex((x) => x.id === id) + 1} of ${next.clips.length}.`);
    },
    /** Where raw footage goes. */
    after: () => {
      const s = useEditor.getState().selected;
      return s === 'outro' ? (cut.clips.at(-1)?.id ?? 'intro') : s;
    },
    add(after: string) {
      if (!stretch || !free()) return;
      const id = nextId(cut);
      const { seg, from, to } = stretch;
      edit((c) => insertAfter(c, { id, seg, in: from, out: to }, after));
      showClip(id);
      say(`Added after ${quoted(name(after))}.`);
    },
    undo: () => {
      if (!free()) return;
      if (!useEditor.getState().cut?.past.length) say('There is nothing to undo.');
      else {
        useEditor.getState().undo();
        say('Undone.');
      }
    },
    redo: () => {
      if (!free()) return;
      if (!useEditor.getState().cut?.future.length) say('There is nothing to redo.');
      else {
        useEditor.getState().redo();
        say('Redone.');
      }
    },
  };
}
