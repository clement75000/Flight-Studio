import { shotsOf } from './bookends';
import { clipSeconds, type Bookend, type Clip, type Cut } from './edl';

/** What the user changed in a cut themselves: the difference with the cut as Claude left it. */

const overlap = (a: Clip, b: Clip) =>
  a.seg === b.seg ? Math.min(a.out, b.out) - Math.max(a.in, b.in) : 0;
const name = (c: Clip) => {
  const called = c.title || c.phase;
  return `${called ? `“${called}”` : 'a clip'}${c.title && c.phase ? ` (${c.phase})` : ''}`;
};
const s = (n: number) => `${Math.round(n * 10) / 10} s`;

const words = (c: Clip | Bookend, k: 'title' | 'sub') => (c[k] ?? '').trim();
const reworded = (was: Clip | Bookend, now: Clip | Bookend, what: string): string[] =>
  (['title', 'sub'] as const).flatMap((k) => {
    const [a, b] = [words(was, k), words(now, k)];
    if (a === b) return [];
    const kind = k === 'title' ? 'title' : 'line under the title';
    if (!b) return [`Took the ${kind} “${a}” off ${what}`];
    return [a ? `Changed the ${kind} “${a}” to “${b}”` : `Gave ${what} the ${kind} “${b}”`];
  });

/** Less than this is the slip of a hand, in seconds. */
const NOTICED = 0.5;
/** Each change in words, for Claude to learn from. A clip is known by its footage: a split gives it new ids. */
export function changedByHand(claude: Cut, now: Cut): string[] {
  const out: string[] = [];
  const pieces = new Map<Clip, Clip[]>(claude.clips.map((c) => [c, []]));
  for (const c of now.clips) {
    const [best] = claude.clips
      .filter((b) => overlap(b, c) > 0)
      .sort(
        (a, b) => Number(b.id === c.id) - Number(a.id === c.id) || overlap(b, c) - overlap(a, c),
      );
    if (best) pieces.get(best)?.push(c);
    else out.push(`Added ${name(c)}, ${s(clipSeconds(c))} that Claude had left out`);
  }
  for (const [was, all] of pieces) {
    const [first] = all;
    if (!first) {
      out.push(`Left out ${name(was)}, ${s(clipSeconds(was))}${was.why ? `: ${was.why}` : ''}`);
      continue;
    }
    const before = was.out - was.in;
    const after = all.reduce((n, c) => n + c.out - c.in, 0);
    if (Math.abs(after - before) > NOTICED)
      out.push(
        `Made ${name(was)} ${after < before ? 'shorter' : 'longer'}: ${s(after)} of footage instead of ${s(before)}${all.length > 1 ? `, in ${all.length} pieces` : ''}`,
      );
    const [a, b] = [was.speed ?? 1, first.speed ?? 1];
    if (a !== b) out.push(`Played ${name(was)} at ×${b} instead of ×${a}`);
    if ((was.pip ?? 'auto') !== (first.pip ?? 'auto'))
      out.push(`Set the app’s picture in ${name(was)} to ${first.pip ?? 'auto'}`);
    out.push(...reworded(was, first, name(was)));
  }
  const place = (c: Clip) => now.clips.indexOf(pieces.get(c)?.[0] ?? c);
  const kept = claude.clips.filter((c) => pieces.get(c)?.length);
  if (kept.some((c, i) => i > 0 && place(c) < place(kept[i - 1] ?? c)))
    out.push(
      `Put the clips in another order: ${kept
        .toSorted((a, b) => place(a) - place(b))
        .map(name)
        .join(', ')}`,
    );
  for (const [k, what] of [
    ['intro', 'the opening'],
    ['outro', 'the ending'],
  ] as const) {
    const [a, b] = [claude[k], now[k]];
    const shots = [claude, now].map((c) => JSON.stringify(shotsOf(c, k)));
    if (shots.some((x) => x !== '[]')) {
      // One of them is only what stands in for the shots.
      if (shots[0] !== shots[1]) out.push(`Chose other shots for ${what}`);
    } else if (a.seg !== b.seg || Math.min(a.out, b.out) <= Math.max(a.in, b.in))
      out.push(`Chose another shot for ${what}`);
    else if (Math.abs(a.out - a.in - (b.out - b.in)) > NOTICED)
      out.push(`Made ${what} ${s(b.out - b.in)} long instead of ${s(a.out - a.in)}`);
    out.push(...reworded(a, b, what));
  }
  return out;
}
