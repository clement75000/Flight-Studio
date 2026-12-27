import { randomUUID } from 'node:crypto';
import { appendFileSync, lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import {
  chatLineSchema,
  readChat,
  sessionSchema,
  type Ability,
  type ChatEvent,
  type ChatKind,
  type ChatLine,
  type ChatSummary,
  type ChatView,
  type Permit,
} from '@flight-studio/core';
import type { Step } from '@flight-studio/media';
import { PATIENCE_MS, SessionGone, type Session, type Talk } from './claude';
import type { Config } from './config';
import { readLines, type Flights } from './flights';
import { Refused, said } from './refused';

/** Where the shot plan is made, before its flight exists. */
export const NEXT = 'next';
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EVERY_MS = 120;
const MOST_TEXT = 100_000;
const MOST_PROMPT = 400_000;
const MOST_STEPS = 400;
/** What one conversation may hold, and how much of it a page is sent. */
const MOST_BYTES = 6_000_000;
const MOST_ITEMS = 300;

export interface Kept {
  readonly view: ChatView;
  readonly home: 'flight' | 'next';
  readonly session: Session | null;
}
/** A conversation at work: what is not in its file yet, and how far the file is. */
interface Live {
  count: number;
  partial: string;
  sent: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** A question of Claude's that waits for the user. */
interface Question {
  readonly flight: string;
  readonly chat: string;
  readonly ability: Ability;
  /** Null: nobody waits for it any more, so nothing is written down. */
  readonly answer: (how: Permit | 'late' | null) => void;
}

/** The conversations with Claude, one file each in the flight's `studio/chats`. */
export class Chats {
  private readonly live = new Map<string, Live>();
  private readonly questions = new Map<string, Question>();
  /** How long a question waits. */
  patience = PATIENCE_MS;
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly tell: (e: ChatEvent) => void,
  ) {}

  /** The folder of a flight, or of the shot plan for the next one. */
  home(flight: string): string {
    return flight === NEXT ? join(this.config.data, NEXT) : this.flights.folder(flight);
  }
  private folder(flight: string): string {
    return join(this.home(flight), 'studio', 'chats');
  }
  private file(flight: string, id: string): string {
    const file = join(this.folder(flight), `${id}.jsonl`);
    try {
      // A link would lead out of the flight's folder.
      if (
        ID.test(id) &&
        lstatSync(file).isFile() &&
        realpathSync(file).startsWith(realpathSync(this.home(flight)) + sep)
      )
        return file;
    } catch {
      /* not there */
    }
    throw new Refused(404, 'There is no such conversation in this flight.');
  }

  list(flight: string, on: (id: string) => boolean): ChatSummary[] {
    let names: string[];
    const dir = this.folder(flight);
    try {
      names = readdirSync(dir);
    } catch {
      return [];
    }
    return names
      .flatMap((n) => {
        try {
          const { view } = this.kept(flight, n.replace(/\.jsonl$/, ''));
          const { id, kind, title, at, cost, lost } = view;
          return [{ id, kind, title, at, cost, lost, on: on(id) }];
        } catch {
          return []; // not one of ours
        }
      })
      .sort((a, b) => b.at - a.at);
  }

  kept(flight: string, id: string): Kept {
    const lines = readLines(this.file(flight, id), chatLineSchema);
    const view = readChat(id, lines);
    if (!view || lines[0]?.t !== 'open')
      throw new Refused(422, 'This conversation can’t be read: its file is damaged.');
    return {
      view: { ...view, partial: this.live.get(id)?.partial ?? '' },
      home: lines[0].home,
      session: lines.findLast((l) => l.t === 'session')?.session ?? null,
    };
  }
  /** What a page shows: the newest part, and nothing of the whole requests but where they are. */
  view(flight: string, id: string, on: boolean): ChatView {
    const { view } = this.kept(flight, id);
    const left = Math.max(0, view.items.length - MOST_ITEMS);
    return { ...view, on, left, items: view.items.slice(left) };
  }
  prompt(flight: string, id: string, n: number): string {
    const line = readLines(this.file(flight, id), chatLineSchema)[n];
    if (line?.t !== 'prompt') throw new Refused(404, 'That request is not in this conversation.');
    return line.text;
  }

  open(flight: string, kind: ChatKind, title: string, text: string): string {
    const id = randomUUID();
    mkdirSync(this.folder(flight), { recursive: true });
    const at = Date.now();
    const line: ChatLine = {
      t: 'open',
      at,
      kind,
      title: title.replace(/\s+/g, ' ').trim().slice(0, 80),
      home: flight === NEXT ? 'next' : 'flight',
    };
    appendFileSync(join(this.folder(flight), `${id}.jsonl`), `${JSON.stringify(line)}\n`);
    this.ask(flight, id, text);
    return id;
  }
  /** The user's words. They are kept at once, also while the request waits for its turn. */
  ask(flight: string, id: string, text: string): void {
    if (lstatSync(this.file(flight, id)).size > MOST_BYTES)
      throw new Refused(409, 'This conversation has grown too long. Start a new one.');
    // A line cut short by a crash must not swallow this one.
    appendFileSync(this.file(flight, id), '\n');
    this.add(flight, id, { t: 'ask', at: Date.now(), by: 'you', text });
  }

  private at(flight: string, id: string): Live {
    let l = this.live.get(id);
    if (!l) {
      const count = readLines(this.file(flight, id), chatLineSchema).length;
      l = { count, partial: '', sent: 0, timer: null };
      this.live.set(id, l);
    }
    return l;
  }
  private add(flight: string, id: string, line: ChatLine): void {
    const l = this.at(flight, id);
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    if (line.t !== 'session') {
      l.partial = '';
      l.sent = 0;
    } else this.flush(flight, id, l);
    appendFileSync(this.file(flight, id), `${JSON.stringify(line)}\n`);
    // The whole request is only sent when it is opened.
    this.tell({ flight, id, n: l.count, line: line.t === 'prompt' ? { ...line, text: '' } : line });
    l.count++;
  }
  private flush(flight: string, id: string, l: Live): void {
    if (l.partial.length > l.sent)
      this.tell({ flight, id, n: l.count, from: l.sent, text: l.partial.slice(l.sent) });
    l.sent = l.partial.length;
  }

  /** The conversation in which Claude waits for a yes or a no. */
  get asks(): { flight: string; chat: string } | null {
    const [q] = this.questions.values();
    return q ? { flight: q.flight, chat: q.chat } : null;
  }
  /** What the user says to it. "Until it has answered" counts for all like it that wait. */
  permit(flight: string, chat: string, id: string, how: Permit): void {
    const q = this.questions.get(id);
    if (!q || q.flight !== flight || q.chat !== chat)
      throw new Refused(409, 'Claude no longer waits for this answer.');
    if (how === 'answer')
      for (const x of [...this.questions.values()])
        if (x.chat === chat && x.ability === q.ability) x.answer(how);
    q.answer(how);
  }

  /** Does the work of one turn and writes down how it went. The work's own error is passed on. */
  async turn(
    flight: string,
    id: string,
    step: Step,
    work: (talk: Talk) => Promise<void>,
  ): Promise<void> {
    let cost = 0;
    let tokens = 0;
    let steps = 0;
    // A full disk or a folder taken away must not end the work itself.
    const add = (line: ChatLine) => {
      try {
        this.add(flight, id, line);
      } catch {
        /* the conversation has a hole, the film does not */
      }
    };
    const now = () => ({ at: Date.now() });
    const talk: Talk = {
      prompt: (text) => {
        add({ t: 'prompt', ...now(), text: text.slice(0, MOST_PROMPT) });
      },
      again: (text) => {
        add({ t: 'ask', ...now(), by: 'studio', text });
      },
      session: (session) => {
        if (sessionSchema.safeParse(session).success) add({ t: 'session', ...now(), session });
      },
      step: (text, detail) => {
        if (steps++ < MOST_STEPS) add({ t: 'step', ...now(), text, detail });
      },
      writing: (text) => {
        const l = this.live.get(id);
        if (!l || text.length > MOST_TEXT) return;
        if (!text.startsWith(l.partial))
          add({ t: 'step', ...now(), text: 'Claude is writing its answer again', detail: '' });
        l.partial = text;
        l.timer ??= setTimeout(() => {
          l.timer = null;
          this.flush(flight, id, l);
        }, EVERY_MS);
      },
      say: (text) => {
        add({ t: 'say', ...now(), text: text.slice(0, MOST_TEXT) });
      },
      offer: (changes) => {
        add({ t: 'offer', ...now(), changes });
      },
      ask: (ability, text, detail) =>
        new Promise((done) => {
          // Stopped, and not gone yet: nobody is asked any more.
          if (step.signal.aborted) {
            done('refused');
            return;
          }
          const question = randomUUID();
          const answer = (how: Permit | 'late' | null) => {
            clearTimeout(timer);
            if (!this.questions.delete(question)) return;
            if (how) {
              add({ t: 'permitted', ...now(), id: question, how });
              if (!this.asks) step.say('Claude is thinking', null);
            }
            done(how ?? 'refused');
          };
          const timer = setTimeout(answer, this.patience, 'late');
          this.questions.set(question, { flight, chat: id, ability, answer });
          add({ t: 'permit', ...now(), id: question, ability, text, detail });
          step.say('Claude asks you something', null);
        }),
      setUp: (part) => {
        add({ t: 'setup', ...now(), part });
      },
      spent: (c, t) => {
        cost += c;
        tokens += t;
      },
    };
    /** Nobody waits for these any more. */
    const drop = () => {
      for (const q of [...this.questions.values()]) if (q.chat === id) q.answer(null);
    };
    const end = (state: 'done' | 'failed' | 'stopped' | 'lost', error = '') => {
      const written = this.live.get(id)?.partial.trim();
      if (written && state !== 'done') talk.say(written);
      add({ t: 'end', ...now(), state, error: error.slice(0, 4000), cost, tokens });
      const timer = this.live.get(id)?.timer;
      if (timer) clearTimeout(timer);
      this.live.delete(id);
    };
    step.signal.addEventListener('abort', drop, { once: true });
    try {
      await work(talk);
      end('done');
    } catch (e) {
      if (step.signal.aborted) end('stopped');
      else end(e instanceof SessionGone ? 'lost' : 'failed', said(e));
      throw e;
    } finally {
      step.signal.removeEventListener('abort', drop);
      drop();
    }
  }
}
