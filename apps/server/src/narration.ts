import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  cameraOf,
  captionsOf,
  guessSeconds,
  inTurn,
  layout,
  narrationSchema,
  numbered,
  onFilm,
  placeLines,
  srt,
  type Caption,
  type FlightView,
  type Line,
  type LineView,
  type Narration as Script,
  type NarrationView,
  type QuoteView,
} from '@flight-studio/core';
import {
  burnCaptions,
  mixVoice,
  speakLines,
  type Cue,
  type Python,
  type Step,
} from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused } from './refused';

/** Names a voice file by what it says and who says it, so nothing is spoken twice. */
const keyOf = (voice: string, text: string) =>
  createHash('sha256')
    .update(JSON.stringify([voice, text]))
    .digest('hex')
    .slice(0, 16);

/** The voice over a film and the words on it (ADR 0013). */
export class Narration {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}
  private path(id: string, name: string): string {
    return join(this.flights.folder(id), 'studio', name);
  }

  script(id: string): Script {
    const r = narrationSchema.safeParse(readJson(this.path(id, 'narration.json')) ?? {});
    return r.success ? r.data : narrationSchema.parse({});
  }
  save(id: string, script: Script): void {
    if (new Set(script.lines.map((l) => l.id)).size !== script.lines.length)
      throw new Refused(422, 'Two lines have the same name. Load the page again.');
    writeWhole(this.path(id, 'narration.json'), JSON.stringify(script, null, 2));
  }
  /** A first script is there to work on at once. A later one waits beside the user's. */
  bring(id: string, lines: readonly Omit<Line, 'id'>[]): void {
    const now = this.script(id);
    if (now.lines.length)
      writeWhole(this.path(id, 'narration-offer.json'), JSON.stringify(numbered(lines), null, 2));
    else this.save(id, { ...now, lines: numbered(lines) });
  }
  private offer(id: string): Line[] | null {
    const r = narrationSchema.shape.lines.safeParse(
      readJson(this.path(id, 'narration-offer.json')) ?? undefined,
    );
    return r.success && r.data.length ? r.data : null;
  }
  decide(id: string, accept: boolean): void {
    const offer = this.offer(id);
    if (!offer) throw new Refused(409, 'There is no other script any more.');
    if (accept) this.save(id, { ...this.script(id), lines: offer });
    rmSync(this.path(id, 'narration-offer.json'), { force: true });
  }

  /** How long each voice file lasts, by its name. */
  private spoken(id: string): Record<string, number> {
    const r = z
      .record(z.string(), z.number())
      .safeParse(readJson(this.path(id, 'voice/spoken.json')));
    return r.success ? r.data : {};
  }
  private lines(v: FlightView, s: Script): (Line & LineView)[] {
    const spoken = this.spoken(v.id);
    const known = s.lines.map((l) => {
      const key = keyOf(s.voice, l.text);
      const file = `studio/voice/${key}.mp3`;
      const there = Object.hasOwn(spoken, key) && existsSync(join(v.folder, file));
      return {
        ...l,
        seconds: (there ? spoken[key] : undefined) ?? guessSeconds(l.text),
        file: there ? file : null,
      };
    });
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    const placed = new Map(placeLines(known, film).map((p) => [p.id, p]));
    return known.flatMap((l) => {
      const p = placed.get(l.id);
      return p ? [{ ...l, ...p }] : [];
    });
  }
  /** What is said in the flight and is in the film. */
  private quotes(v: FlightView): (QuoteView & { to: number })[] {
    if (!v.cut) return [];
    const film = layout(v.cut, cameraOf(v.takes));
    return v.moments
      .filter((m) => m.kind === 'speech')
      .flatMap((m) =>
        onFilm(film, m.seg, m.t0, m.t1)
          .slice(0, 1)
          .map(([at, to]) => ({ seg: m.seg, t0: m.t0, at, to, heard: m.title })),
      );
  }
  view(id: string): NarrationView {
    const v = this.flights.view(id);
    const script = this.script(id);
    return {
      script,
      offer: this.offer(id),
      lines: this.lines(v, script).map(({ id: name, seconds, file, at, late, over }) => ({
        ...{ id: name, seconds, file, at, late, over },
      })),
      quotes: this.quotes(v).map(({ seg, t0, at, heard }) => ({ seg, t0, at, heard })),
      missing: this.config.voicePython ? '' : this.config.musicFix,
    };
  }
  private python(): Python {
    const python = this.config.voicePython;
    if (!python)
      throw new Refused(503, `A voice needs one more thing on this PC. ${this.config.musicFix}`);
    return python;
  }

  /** Gives a voice to the lines that have none. Only the user's button starts this: their words leave the PC. */
  async speak(id: string, step: Step): Promise<void> {
    const s = this.script(id);
    const out = this.path(id, 'voice');
    const spoken = this.spoken(id);
    const texts = new Map(
      s.lines.filter((l) => l.text).map((l) => [keyOf(s.voice, l.text), l.text]),
    );
    const waiting = [...texts]
      .filter(([key]) => !Object.hasOwn(spoken, key) || !existsSync(join(out, `${key}.mp3`)))
      .map(([key, text]) => ({ id: key, text }));
    if (waiting.length) {
      mkdirSync(out, { recursive: true });
      const made = await speakLines(this.config.tools, this.python(), out, s.voice, waiting, step);
      writeWhole(join(out, 'spoken.json'), JSON.stringify({ ...spoken, ...made }));
    }
    // A voice that was asked for is meant to be heard. The script may have changed meanwhile.
    this.save(id, { ...this.script(id), on: true });
  }

  /** Names what is laid on the film; empty when nothing is. */
  stamp(id: string): string {
    const s = this.script(id);
    const lines = s.on ? s.lines.filter((l) => l.text) : [];
    const quotes = s.quotes.filter((q) => q.text);
    if (!lines.length && !quotes.length) return '';
    return createHash('sha256')
      .update(JSON.stringify([lines.length ? [s.voice, lines, s.captions] : [], quotes]))
      .digest('hex')
      .slice(0, 16);
  }
  /** What can't be laid on the film as it is, before a long render finds out. */
  check(v: FlightView): void {
    const s = this.script(v.id);
    if (!s.on) return;
    const lines = this.lines(v, s).filter((l) => l.at !== null && l.text);
    if (lines.some((l) => !l.file))
      throw new Refused(
        409,
        'Some lines of the narration have no voice yet. Press “Make the voice” on the Sound page, or turn the narration off.',
      );
    if (lines.some((l) => l.over))
      throw new Refused(
        409,
        'The narration goes on after the film ends. Shorten its last lines on the Sound page, or move them earlier.',
      );
  }
  /** Lays the voice and the words on a film. Returns the file that has them: `film` when there was nothing to add. */
  async finish(v: FlightView, film: string, step: Step): Promise<string> {
    const s = this.script(v.id);
    const lines = s.on ? this.lines(v, s) : [];
    const cues = lines
      .flatMap((l): Cue[] =>
        l.at === null || !l.file || !l.text
          ? []
          : [
              {
                ...{ id: l.id, at: l.at, end: l.at + l.seconds },
                ...{ file: join(v.folder, l.file), text: l.text },
              },
            ],
      )
      .sort((a, b) => a.at - b.at);
    let made = film;
    if (cues.length) {
      const out = this.path(v.id, 'mix-voice.mp4');
      await mixVoice(this.config.tools, this.python(), made, cues, out, step);
      made = out;
    }
    const said = cues.flatMap((c) => captionsOf(c.text, c.at, c.end));
    const heard = this.quotes(v).flatMap((q) => {
      const text = s.quotes.find((x) => x.seg === q.seg && x.t0 === q.t0)?.text;
      // Long enough to read, though it was said quickly.
      return text ? captionsOf(text, q.at, Math.max(q.to, q.at + 2)) : [];
    });
    const end = v.cut ? (layout(v.cut, cameraOf(v.takes)).at(-1)?.to ?? 0) : 0;
    const within = (list: readonly Caption[]) =>
      inTurn(list.map((c) => ({ ...c, to: Math.min(c.to, end) })));
    const shown = within([...(s.captions ? said : []), ...heard]);
    if (shown.length) {
      const out = this.path(v.id, 'mix-words.mp4');
      await burnCaptions(this.config.tools, made, shown, out, step);
      made = out;
    }
    const all = within([...said, ...heard]);
    if (all.length) writeWhole(this.path(v.id, 'subtitles.srt'), srt(all));
    return made;
  }
  /** The subtitles go beside the film they belong to. */
  subtitles(id: string): void {
    const made = this.path(id, 'subtitles.srt');
    const beside = join(this.flights.folder(id), 'final.srt');
    if (existsSync(made)) writeWhole(beside, readFileSync(made, 'utf8'));
    else rmSync(beside, { force: true });
    rmSync(made, { force: true });
  }
}
