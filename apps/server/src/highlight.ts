import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyOps,
  asFilmed,
  cameraOf,
  filmBytes,
  filmSeconds,
  highlightProblems,
  highlightSchema,
  layout,
  type Cut,
  type FlightView,
  type Highlight as Kept,
  type HighlightView,
  type Op,
} from '@flight-studio/core';
import { renderCut, type Step } from '@flight-studio/media';
import type { Bookends } from './bookends';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import type { MadeVideos } from './made';
import { Refused } from './refused';
import { noRoom, roomFor } from './room';
import { inFront, type Sound } from './sound';

/** Not `highlight.mp4` in the flight's folder: the skill's own is there when somebody made one with it. */
const FILE = 'shorts/highlight.mp4';
const NAME = 'highlight';

/** The highlight: a short film with a cut of its own (ADR 0017). */
export class Highlight {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly sound: Sound,
    private readonly made: MadeVideos,
    private readonly bookends: Bookends,
  ) {}
  private path(id: string, name: string): string {
    return join(this.flights.folder(id), 'studio', name);
  }
  get(id: string): Kept | null {
    const r = highlightSchema.safeParse(readJson(this.path(id, 'highlight.json')));
    return r.success ? r.data : null;
  }
  put(id: string, h: Kept): void {
    writeWhole(this.path(id, 'highlight.json'), JSON.stringify(h, null, 2));
  }
  /** The user's changes to the one that is there. */
  save(id: string, h: Kept): void {
    if (this.get(id)?.story !== h.story)
      throw new Refused(409, 'Claude has made another highlight. Load the page again.');
    this.put(id, h);
  }
  /** Makes the changes the user accepted. */
  accept(id: string, ops: readonly Op[]): void {
    const h = this.get(id);
    if (h && ops.length) this.put(id, { ...h, cut: applyOps(h.cut, ops) });
  }
  private key(h: Kept, stamp: string): string {
    return createHash('sha256')
      .update(JSON.stringify([h.cut, h.music ? inFront(stamp) : '']))
      .digest('hex')
      .slice(0, 16);
  }
  /** `v`: the flight, when it was read already. */
  view(id: string, v: FlightView = this.flights.view(id)): HighlightView {
    const highlight = this.get(id);
    const stamp = this.sound.stamp(id);
    return {
      highlight,
      screens: this.bookends.stills(v.folder, v, highlight?.cut ?? null),
      problems: highlight ? highlightProblems(highlight.cut, v) : [],
      ...this.made.view(id, NAME, FILE, highlight ? this.key(highlight, stamp) : ''),
      music: stamp !== '',
      tune: highlight && this.sound.tune(v, layout(highlight.cut, cameraOf(v.takes))),
    };
  }
  /** Draws its title page and end screen when there is no picture of what they say. */
  async pages(id: string, step: Step): Promise<void> {
    const cut = this.get(id)?.cut;
    if (!cut) return;
    const v = this.flights.view(id);
    const screens = this.bookends.stills(v.folder, v, cut);
    if (this.bookends.old({ takes: v.takes, screens }, cut)) await this.bookends.draw(v, cut, step);
  }
  /** `engineCut` writes the file that the edit engine reads. */
  async render(id: string, engineCut: (dir: string, cut: Cut) => string, step: Step) {
    const v = this.flights.view(id);
    const h = this.get(id);
    if (!h) throw new Refused(409, 'This flight has no highlight yet.');
    if (v.takes.some((t) => !t.ready))
      throw new Refused(409, 'The footage is not ready yet. Make its editing files first.');
    const [problem] = highlightProblems(h.cut, v);
    if (problem) throw new Refused(409, `The highlight can’t be made. ${problem.text}.`);
    const camera = cameraOf(v.takes);
    const need = { sure: 0, guess: 4 * filmBytes(filmSeconds(h.cut, camera)), known: true };
    const { free, state } = await roomFor(this.config, need);
    if (state === 'no') throw noRoom(this.config, 'make the highlight', need, free);
    const laid = h.music ? this.sound.plan(id) : null;
    const key = this.key(h, laid?.stamp ?? '');
    const picture = this.path(id, 'render.mp4');
    // The shots set up for the film may be cut here: the engine has to be told.
    const cut = { ...h.cut, dropShots: v.best.map((b) => b.id) };
    try {
      const ends = await this.bookends.build(v, cut, step);
      step.say('The edit engine checks the cut', null);
      await renderCut(
        this.config.tools,
        v.folder,
        engineCut(v.folder, asFilmed(cut, ends)),
        picture,
        cut.clips.length + 2,
        v.takes.some((t) => t.hasApp),
        step,
      );
    } finally {
      this.bookends.clear(v.folder);
    }
    rmSync(this.path(id, 'render.chapters.txt'), { force: true });
    const placed = layout(h.cut, camera);
    await this.made.finish(v, { name: NAME, file: FILE, key, picture, placed, laid }, step);
  }
}
