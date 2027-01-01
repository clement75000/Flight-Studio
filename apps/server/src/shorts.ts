import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  filmBytes,
  applyShortChanges,
  layoutShort,
  shortEnd,
  shortProblems,
  shortSeconds,
  shortSpec,
  shortsSchema,
  withEnd,
  withShotIds,
  type FlightView,
  type Short,
  type Shorts as All,
  type ShortsView,
  type ShortTake,
  type ShotRange,
  type ShortChange,
} from '@flight-studio/core';
import {
  brandShort,
  canDrawPages,
  drawsCaptions,
  framingSheets,
  readBrand,
  renderShort,
  type EndWords,
  type Step,
} from '@flight-studio/media';
import { PLAIN, plainBrand, PRODUCT } from './bookends';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import type { MadeVideos } from './made';
import { Refused } from './refused';
import { noRoom, roomFor } from './room';
import { inFront, type Sound } from './sound';

const fileOf = (id: string) => `shorts/short-${Number(id)}.mp4`;

/** Vertical Shorts: stories of their own from the footage of a flight (ADR 0016). */
export class Shorts {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly sound: Sound,
    private readonly made: MadeVideos,
  ) {}
  private path(id: string, name: string): string {
    return join(this.flights.folder(id), 'studio', name);
  }
  all(id: string): All {
    const r = shortsSchema.safeParse(readJson(this.path(id, 'shorts.json')) ?? {});
    return r.success ? { list: r.data.list.map(withShotIds) } : shortsSchema.parse({});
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
    this.made.remove(id, short, fileOf(short));
    this.keep(id, { list: this.all(id).list.filter((s) => s.id !== short) });
  }
  /** Adds Claude's. The ones that are there stay as they are. */
  bring(id: string, ideas: readonly Omit<Short, 'id'>[]): void {
    const { list } = this.all(id);
    let last = Math.max(0, ...list.map((s) => Number(s.id)));
    // Never the name of a video that is there.
    const next = (): string => {
      do last++;
      while (this.made.has(id, fileOf(String(last))));
      return String(last);
    };
    this.keep(id, { list: [...list, ...ideas.map((s) => ({ ...s, id: next() }))] });
  }
  /** Makes the changes the user accepted. */
  accept(id: string, changes: readonly ShortChange[]): void {
    if (changes.length) this.keep(id, { list: applyShortChanges(this.all(id).list, changes) });
  }
  takes(v: FlightView): ShortTake[] {
    return v.takes.map((t) => ({
      ...{ seg: t.seg, seconds: t.seconds, camera: t.camera },
      app: existsSync(join(v.folder, 'video', t.seg, 'app.mkv')),
    }));
  }
  /** Why no logo and end screen can be drawn, in words; empty when they can. */
  unable(): string {
    const { skills } = this.config.have;
    return skills && canDrawPages(skills)
      ? ''
      : 'Your media skills are too old for a logo and an end screen. In Claude Code, run /plugin update media@claude-skills.';
  }
  /** What its end screen says. A flight without the app shows no product, so it has no logo at the start either. */
  private words(v: FlightView): { app: boolean; end: EndWords } {
    const app = v.takes.some((t) => t.hasApp);
    const under = 'Full flight on the channel';
    if (app)
      return {
        app,
        end: { name: 'Remote Cockpit', ...PRODUCT, button: 'Free on flightsim.to', under },
      };
    const { title = '', sub = '' } = v.cut?.outro ?? {};
    const tagline = [title, sub].filter(Boolean);
    return { app, end: { name: PLAIN.name, tagline, button: under, under: '', small: '' } };
  }
  private key(s: Short, stamp: string, end: ShotRange | null, v: FlightView): string {
    const { music } = s;
    // Not what its shots are called: a video from before they had names is as good.
    const clips = s.clips.map(({ id: _id, ...c }) => c);
    const branding = end ? [end, this.words(v)] : null;
    // A video with captions in the older style is out of date as soon as the skill draws the new ones.
    const { skills } = this.config.have;
    const words = s.clips.some((c) => c.layout === 'full' && !c.title && (c.sub || c.text));
    const captions = words && skills && drawsCaptions(skills) ? ['captions', 2] : null;
    return createHash('sha256')
      .update(
        JSON.stringify([
          clips,
          music ? inFront(stamp) : '',
          ...(branding ? [branding] : []),
          ...(captions ? [captions] : []),
        ]),
      )
      .digest('hex')
      .slice(0, 16);
  }
  /** `v`: the flight, when it was read already. */
  view(id: string, v: FlightView = this.flights.view(id)): ShortsView {
    const takes = this.takes(v);
    const shorts = this.all(id);
    const stamp = this.sound.stamp(id);
    return {
      shorts,
      views: shorts.list.map((s) => {
        const end = shortEnd(s, takes, v.cut);
        const seconds = shortSeconds(withEnd(s, end), takes);
        return {
          ...{ id: s.id, seconds, problems: shortProblems(s, takes, seconds) },
          ...this.made.view(id, s.id, fileOf(s.id), this.key(s, stamp, end, v)),
        };
      }),
      noBranding: this.unable(),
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
  /** Lays the logo and the end screen over a Short whose last clip is the shot of that screen. */
  private async brand(v: FlightView, picture: string, endsAt: number, step: Step): Promise<void> {
    const { app, end } = this.words(v);
    const { skills } = this.config.tools;
    const folder = app
      ? join(skills, 'studio', 'products', 'remote-cockpit')
      : join(v.folder, 'studio', 'bookends', 'brand');
    if (!app) plainBrand(folder);
    await brandShort(
      this.config.tools,
      picture,
      readBrand(folder),
      { mark: app ? end.name : '', end, endsAt },
      step,
    );
  }
  private async one(v: FlightView, s: Short, step: Step): Promise<void> {
    const takes = this.takes(v);
    const end = shortEnd(s, takes, v.cut);
    const whole = withEnd(s, end);
    const seconds = shortSeconds(whole, takes);
    const stop = shortProblems(s, takes, seconds).find((p) => p.stops);
    if (stop)
      throw new Refused(
        409,
        `“${s.name}”${stop.clip === null ? '' : `, shot ${stop.clip + 1}`}: ${stop.text}`,
      );
    if (end && this.unable()) throw new Refused(409, this.unable());
    const need = { sure: 0, guess: 4 * filmBytes(seconds), known: true };
    const { free, state } = await roomFor(this.config, need);
    if (state === 'no') throw noRoom(this.config, 'make this Short', need, free);
    const laid = s.music ? this.sound.plan(v.id) : null;
    const key = this.key(s, laid?.stamp ?? '', end, v);
    const file = this.path(v.id, 'short.json');
    writeWhole(file, JSON.stringify(shortSpec(whole, PLAIN.accent), null, 2));
    const picture = this.path(v.id, 'short-render.mp4');
    const app = s.clips.some((c) => c.layout === 'split');
    const t = this.config.tools;
    const last = await renderShort(
      t,
      v.folder,
      file,
      picture,
      { clips: whole.clips.length, app, name: s.name },
      step,
    );
    const placed = layoutShort(whole, takes);
    if (end) await this.brand(v, picture, last ?? placed.at(-1)?.from ?? 0, step);
    await this.made.finish(v, { name: s.id, file: fileOf(s.id), key, picture, placed, laid }, step);
  }
}
