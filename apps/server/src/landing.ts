import { landingSteps, type Job, type LandingStep, type Recording } from '@flight-studio/core';
import type { Step } from '@flight-studio/media';
import { FIRST_WORDS } from './chat-routes';
import type { Chats } from './chats';
import { signedIn } from './claude';
import type { Config } from './config';
import type { Flights } from './flights';
import type { Jobs } from './jobs';
import type { Studio } from './studio';
import type { Usage } from './usage';

export interface LandingParts {
  readonly config: Config;
  readonly flights: Flights;
  readonly jobs: Jobs;
  readonly studio: Studio;
  readonly chats: Chats;
  readonly usage: Usage;
}

/**
 * What happens by itself when a flight has landed (ADR 0010): the footage is prepared, then Claude finds the
 * charts and makes the first cut, and then looks at it as a critic or the film is rendered, as far as the user chose.
 * What is left to do is in the flight's own file, so it goes on after a restart. A step is taken off that list before
 * Claude is asked: nothing is ever paid for twice.
 */
export class Landing {
  constructor(private readonly p: LandingParts) {}

  /** A recording has ended. A test, and one that broke off, ask nothing of Claude. */
  ended(r: Recording): void {
    if (r.test || r.state === 'starting') return;
    const { config, flights, jobs } = this.p;
    if (r.state === 'done' && !flights.revision(r.flight))
      flights.setMeta(r.flight, {
        landing: landingSteps(
          config.settings.landing,
          // Without the web Claude would read the footage for charts that nobody then looks for.
          config.settings.charts &&
            config.settings.may.web !== 'off' &&
            !this.p.studio.charts.unable(),
        ),
        held: '',
      });
    try {
      jobs.add(r.flight, 'prepare', (s) => this.prepare(r.flight, s));
    } catch {
      /* already waiting: that job goes on with the rest too */
    }
  }
  /** Every preparation goes through here, whoever asked for it. */
  async prepare(id: string, step: Step, asked = false): Promise<void> {
    await this.p.studio.prepare(id, step, asked);
    await this.goOn(id);
  }
  /** After a restart: preparations that were cut short, and flights that were prepared and wait for Claude. */
  resume(): void {
    const { flights, jobs } = this.p;
    const unprepared = flights.unprepared();
    for (const id of unprepared) jobs.add(id, 'prepare', (s) => this.prepare(id, s));
    for (const f of flights.list())
      if (f.landing.length && !unprepared.includes(f.id)) void this.goOn(f.id);
  }
  /** The user stopped it, or does it by hand: the rest is theirs. */
  forget(id: string): void {
    if (this.p.flights.meta(id).landing.length) this.p.flights.setMeta(id, { landing: [] });
  }

  private async goOn(id: string): Promise<void> {
    const { flights, jobs, chats } = this.p;
    const [next] = flights.meta(id).landing;
    if (!next) return;
    const cut = flights.revision(id) !== '';
    // A cut that is there is somebody's work. And what comes after it needs one.
    if (
      cut !== (next === 'critic' || next === 'render') ||
      flights.takes(id).some((t) => !t.ready)
    ) {
      this.forget(id);
      return;
    }
    if (next === 'render') {
      try {
        jobs.add(id, 'render', (s) => this.render(id, s));
      } catch {
        this.forget(id); // the user was faster
      }
      return;
    }
    const held = await this.held();
    if (held) {
      flights.setMeta(id, { landing: [], held });
      return;
    }
    const words = next === 'cut' ? flights.meta(id).brief : '';
    try {
      jobs.check(id, next);
      const first = FIRST_WORDS[next](words);
      const chat = chats.open(id, next, first.title, first.text);
      jobs.add(id, next, (s) => this.work(id, next, chat, words, s), chat);
    } catch {
      this.forget(id); // the user was faster
    }
  }
  /**
   * Charts that the user put in the flight's folder are taken in without a click (ADR 0018): putting them there is the
   * ask. Only once for each file, and the web is not searched for the rest.
   */
  async takeCharts(id: string): Promise<void> {
    const { flights, jobs, chats, studio } = this.p;
    if (jobs.working(id) || jobs.held(id) || flights.meta(id).landing.length) return;
    const takes = flights.takes(id);
    if (!takes.length || takes.some((t) => !t.ready) || !studio.charts.begin(id)) return;
    // The page still has the button for it.
    if (await this.held()) return;
    try {
      jobs.check(id, 'charts');
    } catch {
      return; // the user was faster
    }
    const chat = chats.open(
      id,
      'charts',
      'Charts you added',
      'I put charts in this flight’s folder. Take them in, and draw the route on them.',
    );
    jobs.add(
      id,
      'charts',
      (s) => chats.turn(id, chat, s, (t) => studio.findCharts(id, s, t, false)),
      chat,
    );
  }
  /**
   * Sounds the user added and said where they are from go into the film without a question (ADR 0015): Claude chooses
   * where they play. Once for each file; after that it is the button on the page.
   */
  async placeSounds(id: string): Promise<void> {
    const { flights, jobs, studio } = this.p;
    if (!flights.revision(id) || !studio.effects.unplaced(id).length) return;
    if (await this.held()) return;
    try {
      // One that is running takes in what was added meanwhile.
      jobs.check(id, 'effects');
      if (studio.effects.begin(id)) this.place(id, '', false);
    } catch {
      /* the user was faster */
    }
  }
  place(id: string, words: string, again: boolean): Job {
    const { jobs, chats, studio } = this.p;
    jobs.check(id, 'effects');
    const text = again
      ? 'Place my sounds in the film again.'
      : 'Place the sounds I added in the film.';
    const chat = chats.open(id, 'effects', 'Your sounds', words ? `${text}\n\n${words}` : text);
    return jobs.add(
      id,
      'effects',
      (s) => chats.turn(id, chat, s, (t) => studio.place(id, words, again, s, t)),
      chat,
    );
  }
  /**
   * Several pieces of music go into the film without a question too (ADR 0012): Claude chooses which one carries which
   * part of the story. Again only when there is another track, or by the button on the page.
   */
  async fitMusic(id: string): Promise<void> {
    const { flights, jobs, studio } = this.p;
    if (!flights.revision(id) || !studio.sound.waiting(id).length) return;
    if (studio.sound.missing() || (await this.held())) return;
    try {
      // One that is running takes in what was added meanwhile.
      jobs.check(id, 'music');
      if (studio.sound.begin(id)) this.fit(id, '');
    } catch {
      /* the user was faster */
    }
  }
  fit(id: string, words: string): Job {
    const { jobs, chats, studio } = this.p;
    jobs.check(id, 'music');
    const text = 'Fit my music to the film.';
    const chat = chats.open(id, 'music', 'Your music', words ? `${text}\n\n${words}` : text);
    return jobs.add(
      id,
      'music',
      (s) => chats.turn(id, chat, s, (t) => studio.fitMusic(id, words, s, t)),
      chat,
    );
  }
  /** One button: Claude's first cut, then the film. The user asked for it, so Claude is not held back. */
  film(id: string, chat: string, words: string): (s: Step) => Promise<void> {
    this.p.flights.setMeta(id, { landing: landingSteps('film'), held: '' });
    return (s) => this.work(id, 'cut', chat, words, s);
  }
  private async render(id: string, step: Step): Promise<void> {
    this.forget(id);
    await this.p.studio.render(id, step);
  }
  private async work(
    id: string,
    what: Exclude<LandingStep, 'render'>,
    chat: string,
    words: string,
    step: Step,
  ) {
    const { flights, chats, studio } = this.p;
    const rest = flights.meta(id).landing.slice(1);
    flights.setMeta(id, { landing: rest });
    try {
      await chats.turn(id, chat, step, (t) =>
        what === 'charts'
          ? studio.findCharts(id, step, t)
          : what === 'cut'
            ? studio.firstCut(id, words, step, t)
            : studio.critic(id, step, t),
      );
    } catch (e) {
      // A film is made without charts too: a site may be down. The page says what went wrong.
      if (what === 'charts' && !step.signal.aborted) {
        await this.goOn(id);
        throw e;
      }
      this.forget(id);
      throw e;
    }
    if (what === 'cut') flights.setMeta(id, { fresh: true });
    await this.goOn(id);
  }

  /** Why Claude is not asked by itself now, in words. What the user asks for is never held back. */
  private async held(): Promise<string> {
    const { config, usage } = this.p;
    const command = config.claudeFound;
    if (!command)
      return 'Claude Code was not found, so no cut was made. Install it, then make the first cut here.';
    if ((await signedIn(command, config.data)) === 'signed-out')
      return 'Claude Code is not signed in, so no cut was made. Sign in, then make the first cut here.';
    const { cost, warnAt } = usage.usual().month;
    return warnAt !== null && cost >= warnAt
      ? 'You are past your amount for this month, so Claude did not start by itself. You can still ask for the cut.'
      : '';
  }
}
