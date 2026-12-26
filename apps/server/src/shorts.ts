import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  filmBytes,
  layoutShort,
  shortProblems,
  shortSeconds,
  shortSpec,
  shortsSchema,
  type FlightView,
  type Short,
  type Shorts as All,
  type ShortsView,
  type ShortTake,
} from '@flight-studio/core';
import { framingSheets, renderShort, type Step } from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
import { bytes, type Flights } from './flights';
import { Refused } from './refused';
import { noRoom, roomFor } from './room';
import type { Sound } from './sound';

/** What each finished video was made of, by the Short's id. */
const madeSchema = z.record(
  z.string(),
  z.object({ key: z.string(), credit: z.string(), bytes: z.number() }),
);
const fileOf = (id: string) => `shorts/short-${Number(id)}.mp4`;

/** Vertical Shorts: stories of their own from the footage of a flight (ADR 0016). */
export class Shorts {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly sound: Sound,
  ) {}
  private path(id: string, name: string): string {
    return join(this.flights.folder(id), 'studio', name);
  }
  all(id: string): All {
    const r = shortsSchema.safeParse(readJson(this.path(id, 'shorts.json')) ?? {});
    return r.success ? r.data : shortsSchema.parse({});
  }
  private made(id: string): z.infer<typeof madeSchema> {
    const r = madeSchema.safeParse(readJson(this.path(id, 'shorts-made.json')));
    return r.success ? r.data : {};
  }
  private keep(id: string, all: All): void {
    writeWhole(this.path(id, 'shorts.json'), JSON.stringify(all, null, 2));
  }
  /** The user's changes. A Short that Claude added meanwhile stays, and one that is deleted stays away. */
  save(id: string, all: All): void {
    const mine = new Map(all.list.map((s) => [s.id, s]));
    if (mine.size !== all.list.length)
      throw new Refused(422, 'Two Shorts have the same number. Load the page again.');
    this.keep(id, { list: this.all(id).list.map((s) => mine.get(s.id) ?? s) });
  }
  /** Deletes a Short, with the video that was made of it. */
  remove(id: string, short: string): void {
    const { [short]: was, ...made } = this.made(id);
    if (was) {
      rmSync(join(this.flights.folder(id), fileOf(short)), { force: true });
      writeWhole(this.path(id, 'shorts-made.json'), JSON.stringify(made));
    }
    this.keep(id, { list: this.all(id).list.filter((s) => s.id !== short) });
  }
  /** Adds Claude's. The ones that are there stay as they are. */
  bring(id: string, ideas: readonly Omit<Short, 'id'>[]): void {
    const { list } = this.all(id);
    let last = Math.max(0, ...list.map((s) => Number(s.id)));
    // Never the name of a video that is there.
    const next = (): string => {
      do last++;
      while (existsSync(join(this.flights.folder(id), fileOf(String(last)))));
      return String(last);
    };
    this.keep(id, { list: [...list, ...ideas.map((s) => ({ ...s, id: next() }))] });
  }
  takes(v: FlightView): ShortTake[] {
    return v.takes.map((t) => ({
      ...{ seg: t.seg, seconds: t.seconds, camera: t.camera },
      app: existsSync(join(v.folder, 'video', t.seg, 'app.mkv')),
    }));
  }
  private key(s: Short, stamp: string): string {
    const { id: _id, name: _name, caption: _caption, tags: _tags, why: _why, music, clips } = s;
    return createHash('sha256')
      .update(JSON.stringify([clips, music ? stamp : '']))
      .digest('hex')
      .slice(0, 16);
  }
  view(id: string): ShortsView {
    const v = this.flights.view(id);
    const takes = this.takes(v);
    const shorts = this.all(id);
    const made = this.made(id);
    const stamp = this.sound.stamp(id);
    return {
      shorts,
      views: shorts.list.map((s) => {
        const file = join(v.folder, fileOf(s.id));
        const m = made[s.id];
        const there = m !== undefined && existsSync(file);
        return {
          ...{ id: s.id, seconds: shortSeconds(s, takes), problems: shortProblems(s, takes) },
          file: there ? fileOf(s.id) : null,
          at: there ? statSync(file).mtimeMs : 0,
          current: there && m.key === this.key(s, stamp) && m.bytes === bytes(file),
          credit: there ? m.credit : '',
        };
      }),
      apps: takes.filter((t) => t.app).map((t) => t.seg),
      music: stamp !== '',
    };
  }

  /** Pictures to read the aircraft's place on, by clip. */
  async sheets(id: string, s: Short, step: Step): Promise<Map<number, string>> {
    if (!s.clips.some((c) => c.layout === 'full')) return new Map();
    const file = this.path(id, 'short.json');
    // Without a place, the script draws none.
    const spec = shortSpec(s);
    const clips = spec.clips.map(({ subject: _subject, ...c }) => c);
    writeWhole(file, JSON.stringify({ ...spec, clips }, null, 2));
    return framingSheets(this.config.tools, this.flights.folder(id), file, s.id, step);
  }
  async render(id: string, which: readonly string[], step: Step): Promise<void> {
    for (const n of which) {
      const v = this.flights.view(id);
      if (v.takes.some((t) => !t.ready))
        throw new Refused(409, 'The footage is not ready yet. Make its editing files first.');
      const s = this.all(id).list.find((x) => x.id === n);
      if (!s) continue; // taken out while it waited
      await this.one(v, s, step);
    }
  }
  private async one(v: FlightView, s: Short, step: Step): Promise<void> {
    const takes = this.takes(v);
    const stop = shortProblems(s, takes).find((p) => p.stops);
    if (stop)
      throw new Refused(
        409,
        `“${s.name}”${stop.clip === null ? '' : `, shot ${stop.clip + 1}`}: ${stop.text}`,
      );
    const seconds = shortSeconds(s, takes);
    const need = { sure: 0, guess: 4 * filmBytes(seconds), known: true };
    const { free, state } = await roomFor(this.config, need);
    if (state === 'no') throw noRoom(this.config, 'make this Short', need, free);
    const laid = s.music ? this.sound.plan(v.id) : null;
    const key = this.key(s, laid?.stamp ?? '');
    const file = this.path(v.id, 'short.json');
    writeWhole(file, JSON.stringify(shortSpec(s), null, 2));
    let made = this.path(v.id, 'short-render.mp4');
    const app = s.clips.some((c) => c.layout === 'split');
    const t = this.config.tools;
    await renderShort(t, v.folder, file, made, { clips: s.clips.length, app, name: s.name }, step);
    let credit = '';
    if (laid) {
      const picture = made;
      made = this.path(v.id, 'mix.mp4');
      credit = await this.sound.under(v, layoutShort(s, takes), laid, picture, made, step);
      rmSync(picture, { force: true });
    }
    mkdirSync(join(v.folder, 'shorts'), { recursive: true });
    const out = join(v.folder, fileOf(s.id));
    try {
      renameSync(made, out);
    } catch {
      throw new Error(
        `The Short is made, but ${fileOf(s.id)} is open in another program. Close it and try again.`,
      );
    }
    writeWhole(
      this.path(v.id, 'shorts-made.json'),
      JSON.stringify({ ...this.made(v.id), [s.id]: { key, credit, bytes: bytes(out) } }),
    );
  }
}
