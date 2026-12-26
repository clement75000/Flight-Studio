import { randomUUID } from 'node:crypto';
import type { Job, JobKind } from '@flight-studio/core';
import type { Step } from '@flight-studio/media';
import { Refused, said } from './refused';

export const HELD = 'Files of this flight are being removed. Try again in a moment.';
/** Windows finds one folder under several names: "Flight", "flight" and "flight.". */
const plain = (flight: string) => flight.toLowerCase().replace(/[. ]+$/, '');
const same = (a: string, b: string) => plain(a) === plain(b);

type Work = (step: Step) => Promise<void>;

/** One heavy job at a time, and none while a recording runs: this computer is flying. */
export class Jobs {
  private readonly rows: { job: Job; work: Work; stop: AbortController }[] = [];
  private busy = false;
  private readonly holds = new Set<string>();
  /** Told of each job that ended well, before the next one starts. */
  done: (job: Job) => void = () => {};
  constructor(
    private readonly recording: () => boolean,
    /** `turn` is true when a job was added, started or ended, not for its progress. */
    private readonly changed: (flight: string, turn: boolean) => void,
  ) {}

  get list(): Job[] {
    return this.rows.slice(-30).map((r) => r.job);
  }
  get running(): boolean {
    return this.busy;
  }

  /** Whether any work of a flight waits or runs. */
  working(flight: string): boolean {
    return this.rows.some(
      (r) => same(r.job.flight, flight) && ['waiting', 'running'].includes(r.job.state),
    );
  }
  /** Whether work of a flight is in the queue. */
  waiting(flight: string): boolean {
    return this.rows.some((r) => same(r.job.flight, flight) && r.job.state === 'waiting');
  }
  /** How many jobs of a flight have ended: its files may have changed when this has. */
  ended(flight: string): number {
    return this.rows.filter(
      (r) => r.job.flight === flight && !['waiting', 'running'].includes(r.job.state),
    ).length;
  }
  /** Keeps every job away from a flight whose files are being removed. Returns what lets them in again. */
  hold(flight: string): () => void {
    if (this.held(flight)) throw new Refused(409, HELD);
    if (this.working(flight))
      throw new Refused(409, 'This flight has work that waits or runs. Let it finish, or stop it.');
    this.holds.add(flight);
    return () => this.holds.delete(flight);
  }
  held(flight: string): boolean {
    return [...this.holds].some((h) => same(h, flight));
  }

  /** Whether a conversation has a job that waits or runs. */
  talking(chat: string): boolean {
    return this.rows.some(
      (r) => r.job.chat === chat && ['waiting', 'running'].includes(r.job.state),
    );
  }
  /** Refuses what is already being done. Replies in different conversations may wait side by side. */
  check(flight: string, kind: JobKind, chat?: string): void {
    if (this.held(flight)) throw new Refused(409, HELD);
    if (chat && this.talking(chat))
      throw new Refused(409, 'Claude is still answering in this conversation.');
    if (
      kind !== 'chat' &&
      this.rows.some(
        (r) =>
          r.job.flight === flight &&
          r.job.kind === kind &&
          ['waiting', 'running'].includes(r.job.state),
      )
    )
      throw new Refused(409, 'This is already being done.');
  }

  add(flight: string, kind: JobKind, work: Work, chat?: string): Job {
    this.check(flight, kind, chat);
    const row = {
      job: {
        id: randomUUID(),
        flight,
        kind,
        state: 'waiting',
        text: '',
        progress: null,
        at: Date.now(),
        error: '',
        ...(chat ? { chat } : {}),
      } as Job,
      work,
      stop: new AbortController(),
    };
    this.rows.push(row);
    this.changed(flight, true);
    void this.next();
    return row.job;
  }

  stop(id: string): void {
    const row = this.rows.find((r) => r.job.id === id);
    if (!row) throw new Refused(404, 'There is no such job.');
    if (row.job.state === 'waiting') this.set(row, { state: 'stopped' });
    row.stop.abort();
  }
  /** Ends work of one kind that something else takes the place of. */
  stopKind(flight: string, kind: JobKind): void {
    for (const { job } of this.rows)
      if (job.flight === flight && job.kind === kind && ['waiting', 'running'].includes(job.state))
        this.stop(job.id);
  }
  stopAll(): void {
    for (const r of this.rows) r.stop.abort();
  }

  /** Starts the next job when nothing stands in the way. Also called when a recording ends. */
  async next(): Promise<void> {
    if (this.busy) return;
    const row = this.rows.find((r) => r.job.state === 'waiting');
    if (!row) return;
    if (this.recording()) {
      this.set(row, { text: 'Waits for the recording to end' });
      return;
    }
    this.busy = true;
    this.set(row, { state: 'running', text: 'Starting' });
    let told = 0;
    try {
      await row.work({
        signal: row.stop.signal,
        say: (text, progress) => {
          if (text === row.job.text && Date.now() - told < 400) return;
          told = Date.now();
          this.set(row, { text, progress });
        },
      });
      this.set(row, { state: 'done', text: '', progress: 1 });
      try {
        this.done(row.job);
      } catch {
        /* the work itself is done */
      }
    } catch (e) {
      this.set(
        row,
        row.stop.signal.aborted
          ? { state: 'stopped', text: '' }
          : { state: 'failed', error: said(e).slice(0, 4000) },
      );
    } finally {
      this.busy = false;
    }
    void this.next();
  }

  private set(row: (typeof this.rows)[number], change: Partial<Job>) {
    row.job = { ...row.job, ...change };
    this.changed(row.job.flight, change.state !== undefined);
  }
}
