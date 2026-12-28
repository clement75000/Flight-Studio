import { useMemo } from 'react';
import { create } from 'zustand';
import {
  applyOps,
  changesIn,
  reviewOps,
  seenAt,
  type Cut,
  type FlightView,
  type Problem,
  type Proposal,
  type Seen,
} from '@flight-studio/core';
import { flightUrl, keys, post, queries } from '../shared/api';
import { draftOf, useEditor } from './editor';

/** Which film the room plays: the one there is, or the one the ticked changes would make. */
export type Side = Seen['side'];
interface Review {
  /** The proposal this is about. Another one starts afresh. */
  readonly of: string;
  /** Changes left out. Null until the user touches one: then those that bring a problem are out. */
  readonly off: readonly number[] | null;
  /** The change being looked at, which shows even when it is left out. */
  readonly peek: number | null;
  readonly side: Side;
}
const FRESH: Review = { of: '', off: null, peek: null, side: 'before' };
interface Store extends Review {
  /** Where the room is asked to be, until it is there. `into` is seconds into the clip. */
  readonly goal: { readonly clip: string; readonly into: number } | null;
}
const useStore = create<Store>(() => ({ ...FRESH, goal: null }));
export const reached = () => {
  useStore.setState({ goal: null });
};
/** Asks the room to show a clip of the film as it is, `into` seconds from its start: past its end is its last picture. */
export const showClip = (clip: string, into = 0) => {
  useStore.setState({ side: 'before', goal: { clip, into } });
};

export interface Waiting {
  readonly proposal: Proposal;
  readonly cut: Cut;
  /** The problems each change would bring, taken alone. */
  readonly brings: readonly (readonly Problem[])[];
  /** Left out, by number: the changes to the cut first, then those to the sounds. */
  readonly off: readonly number[];
  /** The film with the ticked changes, and with the one being looked at. */
  readonly after: Cut;
  /** The clips each film shows changed. */
  readonly changed: Readonly<Record<Side, ReadonlySet<string>>>;
  readonly tick: (i: number, on: boolean) => void;
  readonly look: (i: number) => void;
  readonly decide: (accept: boolean) => Promise<void>;
}

/** The changes Claude proposes for this flight, and what they would make of the film. */
export function useReview(v: FlightView | undefined): {
  cut: Cut | null;
  side: Side;
  goal: Store['goal'];
  waiting: Waiting | null;
  turn: (side: Side, goal?: Store['goal']) => void;
} {
  const mine = useEditor((s) => (v ? draftOf(s, v.id)?.cut?.now : undefined));
  const cut = mine ?? v?.cut ?? null;
  const proposal = cut && changesIn(v?.proposal) ? (v?.proposal ?? null) : null;
  const store = useStore();
  const of = useMemo(() => (proposal ? JSON.stringify(proposal) : ''), [proposal]);
  const now = store.of === of ? store : FRESH;
  const change = (part: Partial<Store>) => {
    useStore.setState({ of, off: now.off, peek: now.peek, side: now.side, ...part });
  };
  const brings = useMemo(
    () =>
      cut && proposal && v
        ? reviewOps(
            cut,
            proposal.ops,
            Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds])),
            v.best,
          )
        : [],
    [cut, proposal, v],
  );
  const off = useMemo(
    () => now.off ?? brings.flatMap((b, i) => (b.length ? [i] : [])),
    [now.off, brings],
  );
  const film = useMemo(() => {
    if (!cut || !proposal) return null;
    const at = proposal.ops.flatMap((_, i) => (off.includes(i) && i !== now.peek ? [] : [i]));
    const ops = at.map((i) => proposal.ops[i]!);
    const seen = seenAt(cut, ops);
    const clips = (side: Side) => new Set(seen.flatMap((s) => (s.side === side ? [s.clip] : [])));
    return {
      after: applyOps(cut, ops),
      changed: {
        before: new Set(proposal.ops.flatMap((o) => ('clip' in o ? [o.clip] : []))),
        after: clips('after'),
      },
    };
  }, [cut, proposal, off, now.peek]);
  return {
    cut,
    side: film ? now.side : 'before',
    goal: store.goal,
    turn: (side, goal = null) => {
      change({ side, goal });
    },
    waiting:
      v && cut && proposal && film
        ? {
            proposal,
            cut,
            brings,
            off,
            ...film,
            tick: (i, on) => {
              change({
                off: on ? off.filter((n) => n !== i) : [...off.filter((n) => n !== i), i],
                peek: null,
              });
            },
            look: (i) => {
              const ops = proposal.ops.flatMap((o, n) =>
                off.includes(n) && n !== i ? [] : [{ o, n }],
              );
              const seen = seenAt(
                cut,
                ops.map((x) => x.o),
              )[ops.findIndex((x) => x.n === i)];
              if (seen) change({ peek: i, side: seen.side, goal: { clip: seen.clip, into: 0 } });
            },
            decide: async (accept) => {
              const ticked = (list: readonly unknown[], first: number) =>
                list.flatMap((_, i) => (accept && !off.includes(first + i) ? [i] : []));
              const chosen = ticked(proposal.ops, 0);
              const sounds = ticked(proposal.sounds, proposal.ops.length);
              await post(`${flightUrl(v.id)}/proposal/decide`, { accepted: chosen, sounds });
              if (chosen.length) {
                const editor = useEditor.getState();
                editor.sync(v);
                editor.edit((c) =>
                  applyOps(
                    c,
                    chosen.map((i) => proposal.ops[i]!),
                  ),
                );
              }
              useStore.setState({ ...FRESH, goal: null });
              await queries.invalidateQueries({ queryKey: keys.flight(v.id) });
              await queries.invalidateQueries({ queryKey: keys.flights });
            },
          }
        : null,
  };
}
