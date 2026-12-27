import { useState } from 'react';
import type { Settings } from '@flight-studio/core';

/** What the Save key saves. The other two are set elsewhere, at once. */
export type Saved = Omit<Settings, 'remote' | 'director'>;
type Name = keyof Saved;
/** What was changed and not saved yet, and what each setting was when its change began. */
export interface Draft {
  readonly mine: Partial<Saved>;
  readonly was: Partial<Saved>;
}
export const NOTHING: Draft = { mine: {}, was: {} };

/** By what they hold: a setting may be a list or have parts, and is read anew from the server. */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const names = Object.keys({ ...a, ...b }) as never[];
  return Array.isArray(a) === Array.isArray(b) && names.every((k) => same(a[k], b[k]));
};
const without = (from: Partial<Saved>, names: readonly Name[]): Partial<Saved> =>
  Object.fromEntries(Object.entries(from).filter(([k]) => !names.includes(k as Name)));
const drop = (d: Draft, names: readonly Name[]): Draft => ({
  mine: without(d.mine, names),
  was: without(d.was, names),
});

export function change<K extends Name>(d: Draft, saved: Saved, k: K, v: Saved[K]): Draft {
  if (same(v, saved[k])) return drop(d, [k]);
  return { mine: { ...d.mine, [k]: v }, was: k in d.was ? d.was : { ...d.was, [k]: saved[k] } };
}
/** Only what differs is sent, so a setting changed elsewhere meanwhile is not put back. */
export const changes = (d: Draft, saved: Saved): Partial<Saved> =>
  without(
    d.mine,
    (Object.keys(d.mine) as Name[]).filter((k) => same(d.mine[k], saved[k])),
  );
/** Changed here and, since, somewhere else too: saving would replace that. */
export const clashes = (d: Draft, saved: Saved): Name[] =>
  (Object.keys(changes(d, saved)) as Name[]).filter((k) => !same(d.was[k], saved[k]));
/** After a save: what was typed while it ran stays. */
export const settle = (d: Draft, sent: Partial<Saved>): Draft =>
  drop(
    d,
    (Object.keys(sent) as Name[]).filter((k) => same(d.mine[k], sent[k])),
  );

/** Outlives the page: going to look at something else loses nothing. */
let kept = NOTHING;
export function useDraft(): [Draft, (next: (d: Draft) => Draft) => void] {
  const [draft, setDraft] = useState(kept);
  return [
    draft,
    (next) => {
      kept = next(kept);
      setDraft(kept);
    },
  ];
}
