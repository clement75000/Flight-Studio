import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { create } from 'zustand';
import {
  applyOps,
  applyShortChanges,
  changesIn,
  reviewOps,
  reviewShortChanges,
  seenAt,
  shortsSeenAt,
  type Cut,
  type FlightView,
  type HighlightView,
  type Op,
  type Proposal,
  type Seen,
  type Short,
  type ShortsView,
  type ShortTake,
} from '@flight-studio/core';
import { call, flightUrl, keys, post, queries } from '../shared/api';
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
export interface Goal {
  /** The film, its highlight, or one of the Shorts: each has a page of its own. */
  readonly on: 'film' | 'highlight' | 'shorts';
  readonly clip: string;
  readonly into: number;
  readonly short?: string;
}
interface Store extends Review {
  /** What a page is asked to show, until it does. `into` is seconds into the clip. */
  readonly goal: Goal | null;
}
const useStore = create<Store>(() => ({ ...FRESH, goal: null }));
export const reached = () => {
  useStore.setState({ goal: null });
};
/** Asks the room to show a clip of the film as it is, `into` seconds from its start: past its end is its last picture. */
export const showClip = (clip: string, into = 0) => {
  useStore.setState({ side: 'before', goal: { on: 'film', clip, into } });
};

/** What a change would bring. `stops`: the film can't be made with it. */
export interface Brings {
  readonly text: string;
  readonly stops: boolean;
}
type Changed = Readonly<Record<Side, ReadonlySet<string>>>;
/** A cut as it is, with the ticked changes, and the clips each of the two shows changed. */
export interface Beside {
  readonly now: Cut;
  readonly after: Cut;
  readonly changed: Changed;
}
/** The same for the Shorts. A shot is called by its Short and its own id. */
export interface ShortsBeside {
  readonly now: readonly Short[];
  readonly after: readonly Short[];
  readonly changed: Changed;
}
export const shotKey = (short: string, shot: string): string => `${short} ${shot}`;
export interface Waiting {
  readonly proposal: Proposal;
  readonly cut: Cut;
  /** The problems each change would bring, taken alone. */
  readonly brings: readonly (readonly Brings[])[];
  /** Where each of the lists begins: every change has one number, whatever it is about. */
  readonly first: Readonly<Record<'sounds' | 'highlight' | 'shorts', number>>;
  /** Left out, by number. */
  readonly off: readonly number[];
  /** The film with the ticked changes, and with the one being looked at. */
  readonly after: Cut;
  /** The clips each film shows changed. */
  readonly changed: Changed;
  /** Null when nothing is proposed for them. */
  readonly highlight: Beside | null;
  readonly shorts: ShortsBeside | null;
  readonly tick: (i: number, on: boolean) => void;
  /** Shows a change; answers with the page of the flight it is seen on. */
  readonly look: (i: number) => string;
  readonly decide: (accept: boolean) => Promise<void>;
}

/** The Shorts and the highlight of a flight, as their page reads them too. */
export const shortsQuery = (id: string) => ({
  queryKey: keys.shorts(id),
  queryFn: () => call<ShortsView>('GET', `${flightUrl(id)}/shorts`),
});
export const highlightQuery = (id: string) => ({
  queryKey: keys.highlight(id),
  queryFn: () => call<HighlightView>('GET', `${flightUrl(id)}/highlight`),
});
/** The takes, as the rules of the Shorts look at them. */
export const shortTakes = (v: FlightView, apps: readonly string[]): ShortTake[] =>
  v.takes.map((t) => ({
    ...{ seg: t.seg, seconds: t.seconds, camera: t.camera },
    app: apps.includes(t.seg),
  }));

const lengths = (v: FlightView) => Object.fromEntries(v.takes.map((t) => [t.seg, t.seconds]));
/** A cut with some of the changes. */
function besideOf(now: Cut, ops: readonly Op[], some: readonly number[]): Beside {
  const chosen = some.map((i) => ops[i]!);
  const seen = seenAt(now, chosen);
  return {
    now,
    after: applyOps(now, chosen),
    changed: {
      before: new Set(ops.flatMap((o) => ('clip' in o ? [o.clip] : []))),
      after: new Set(seen.flatMap((x) => (x.side === 'after' ? [x.clip] : []))),
    },
  };
}
function shortsOf(
  now: readonly Short[],
  changes: Proposal['shorts'],
  some: readonly number[],
): ShortsBeside {
  const chosen = some.map((i) => changes[i]!);
  return {
    now,
    after: applyShortChanges(now, chosen),
    changed: {
      before: new Set(
        changes.flatMap(({ op }) => ('shot' in op ? [shotKey(op.short, op.shot)] : [])),
      ),
      after: new Set(
        shortsSeenAt(now, chosen).flatMap((x) =>
          x.side === 'after' && x.shot !== null ? [shotKey(x.short, x.shot)] : [],
        ),
      ),
    },
  };
}

/** The changes Claude proposes for this flight, and what they would make of the film and those beside it. */
export function useReview(v: FlightView | undefined): {
  cut: Cut | null;
  side: Side;
  goal: Goal | null;
  waiting: Waiting | null;
  turn: (side: Side, goal?: Goal | null) => void;
} {
  const mine = useEditor((s) => (v ? draftOf(s, v.id)?.cut?.now : undefined));
  const cut = mine ?? v?.cut ?? null;
  const proposal = cut && changesIn(v?.proposal) ? (v?.proposal ?? null) : null;
  const best = useQuery({
    ...highlightQuery(v?.id ?? ''),
    enabled: Boolean(proposal?.highlight.length),
  });
  const shorts = useQuery({
    ...shortsQuery(v?.id ?? ''),
    enabled: Boolean(proposal?.shorts.length),
  });
  const highlightNow = best.data?.highlight?.cut ?? null;
  const shortsNow = shorts.data ?? null;
  // What they are about is read first, so nothing is accepted before its problems are known.
  const read =
    !(proposal?.highlight.length && best.isPending) &&
    !(proposal?.shorts.length && shorts.isPending);
  const store = useStore();
  const of = useMemo(() => (proposal ? JSON.stringify(proposal) : ''), [proposal]);
  const now = store.of === of ? store : FRESH;
  const change = (part: Partial<Store>) => {
    useStore.setState({ of, off: now.off, peek: now.peek, side: now.side, ...part });
  };
  const first = useMemo(() => {
    const sounds = proposal?.ops.length ?? 0;
    const highlight = sounds + (proposal?.sounds.length ?? 0);
    return { sounds, highlight, shorts: highlight + (proposal?.highlight.length ?? 0) };
  }, [proposal]);
  const brings = useMemo((): Brings[][] => {
    if (!cut || !proposal || !v) return [];
    const of = (c: Cut | null, ops: readonly Op[], whole: FlightView['best']): Brings[][] =>
      c
        ? reviewOps(c, ops, lengths(v), whole).map((list) =>
            list.map(({ text }) => ({ text, stops: true })),
          )
        : ops.map(() => []);
    return [
      ...of(cut, proposal.ops, v.best),
      ...proposal.sounds.map(() => []),
      // The shots the user set up for the film need not be whole in it.
      ...of(highlightNow, proposal.highlight, []),
      ...(shortsNow
        ? reviewShortChanges(
            shortsNow.shorts.list,
            proposal.shorts,
            shortTakes(v, shortsNow.apps),
            cut,
          )
        : proposal.shorts.map(() => [])),
    ];
  }, [cut, proposal, v, highlightNow, shortsNow]);
  const off = useMemo(
    () => now.off ?? brings.flatMap((b, i) => (b.some((x) => x.stops) ? [i] : [])),
    [now.off, brings],
  );
  const films = useMemo(() => {
    if (!cut || !proposal) return null;
    const some = (list: readonly unknown[], from: number) =>
      list.flatMap((_, n) => (off.includes(from + n) && from + n !== now.peek ? [] : [n]));
    const { after, changed } = besideOf(cut, proposal.ops, some(proposal.ops, 0));
    return {
      ...{ after, changed },
      highlight:
        highlightNow && proposal.highlight.length
          ? besideOf(highlightNow, proposal.highlight, some(proposal.highlight, first.highlight))
          : null,
      shorts:
        shortsNow && proposal.shorts.length
          ? shortsOf(shortsNow.shorts.list, proposal.shorts, some(proposal.shorts, first.shorts))
          : null,
    };
  }, [cut, proposal, off, now.peek, highlightNow, shortsNow, first]);
  /** The changes of one list that are ticked, with the one that is looked at, and which of them that is. */
  const among = <T>(list: readonly T[], from: number, i: number) => {
    const some = list.flatMap((o, n) =>
      off.includes(from + n) && from + n !== i ? [] : [{ o, n: from + n }],
    );
    return { list: some.map((x) => x.o), at: some.findIndex((x) => x.n === i) };
  };
  return {
    cut,
    side: films ? now.side : 'before',
    goal: store.goal,
    turn: (side, goal = null) => {
      change({ side, goal });
    },
    waiting:
      v && cut && proposal && films && read
        ? {
            proposal,
            cut,
            brings,
            first,
            off,
            ...films,
            tick: (i, on) => {
              change({
                off: on ? off.filter((n) => n !== i) : [...off.filter((n) => n !== i), i],
                peek: null,
              });
            },
            look: (i) => {
              if (i >= first.shorts) {
                const some = among(proposal.shorts, first.shorts, i);
                const seen = shortsSeenAt(shortsNow?.shorts.list ?? [], some.list)[some.at];
                if (seen) {
                  const { side, short, shot } = seen;
                  change({
                    peek: i,
                    side,
                    goal: { on: 'shorts', short, clip: shot ?? '', into: 0 },
                  });
                }
                return '/shorts';
              }
              const beside = i >= first.highlight;
              const some = beside
                ? among(proposal.highlight, first.highlight, i)
                : among(proposal.ops, 0, i);
              const from = beside ? highlightNow : cut;
              const seen = from && seenAt(from, some.list)[some.at];
              if (seen)
                change({
                  ...{ peek: i, side: seen.side },
                  goal: { on: beside ? 'highlight' : 'film', clip: seen.clip, into: 0 },
                });
              return beside ? '/shorts?part=highlight' : '/cut';
            },
            decide: async (accept) => {
              const ticked = (list: readonly unknown[], from: number) =>
                list.flatMap((_, i) => (accept && !off.includes(from + i) ? [i] : []));
              const chosen = ticked(proposal.ops, 0);
              await post(`${flightUrl(v.id)}/proposal/decide`, {
                accepted: chosen,
                sounds: ticked(proposal.sounds, first.sounds),
                highlight: ticked(proposal.highlight, first.highlight),
                shorts: ticked(proposal.shorts, first.shorts),
              });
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
