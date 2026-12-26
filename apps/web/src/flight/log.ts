import type { FlightView, Job, Moment } from '@flight-studio/core';

export const KIND: Record<Moment['kind'], string> = {
  flight: 'Flight',
  camera: 'Your shots',
  mark: 'Marked',
  speech: 'Spoken',
  app: 'App',
  problem: 'Problems',
};
const ORDER = Object.keys(KIND) as Moment['kind'][];

/** The kinds of moments there are, always in the same order, and how many of each. */
export const kindsOf = (list: readonly Moment[]): { kind: Moment['kind']; count: number }[] =>
  ORDER.map((kind) => ({ kind, count: list.filter((m) => m.kind === kind).length })).filter(
    (k) => k.count > 0,
  );

/** A picture is found a little beside the time asked for. */
const BESIDE = 0.3;
/** The moment that shows at `at`. Several may begin together: then it is the one that was picked. */
export function shownAt(list: readonly Moment[], at: number, picked = ''): Moment | undefined {
  const last = list.findLast((m) => m.t0 <= at + BESIDE);
  const mine = list.find((m) => m.id === picked);
  return last && mine && last.t0 >= mine.t0 && last.t0 <= mine.t0 + BESIDE ? mine : last;
}

/** What Claude does by itself once the footage is prepared (ADR 0010). */
export const afterwards = (v: Pick<FlightView, 'landing'>): string =>
  v.landing.includes('cut')
    ? v.landing.includes('critic')
      ? 'Then Claude makes a first cut and looks at it as a critic.'
      : 'Then Claude makes a first cut.'
    : 'Then you can ask Claude for a first cut.';

/** What to do about a job that failed, where its own message can't know. */
export function whatNow(job: Pick<Job, 'kind'>, v: Pick<FlightView, 'cut'>): string {
  if (job.kind === 'cut')
    return v.cut
      ? 'Your cut is as it was. You can ask for a new one in Claude’s panel.'
      : 'What you wrote is kept. You can ask again under First cut.';
  if (['music', 'samples', 'search', 'effects', 'narrate', 'voice'].includes(job.kind))
    return 'You can try again on the Sound page.';
  if (['shorts', 'highlight', 'short'].includes(job.kind))
    return 'You can try again on the Shorts page.';
  return job.kind === 'note' ? 'Your cut is as it was. You can ask again in Claude’s panel.' : '';
}
