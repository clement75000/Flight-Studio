import { mkdirSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { FlightView, Placed } from '@flight-studio/core';
import type { Step } from '@flight-studio/media';
import { readJson, writeWhole } from './config';
import { bytes, type Flights } from './flights';
import type { Laid, Sound } from './sound';

/** What each finished video was made of, by its name. */
const madeSchema = z.record(
  z.string(),
  z.object({ key: z.string(), credit: z.string(), bytes: z.number() }),
);

/** The videos beside the film: whether they are there, and whether they are what is on the page. */
export class MadeVideos {
  constructor(
    private readonly flights: Flights,
    private readonly sound: Sound,
  ) {}
  private path(id: string): string {
    return join(this.flights.folder(id), 'studio', 'shorts-made.json');
  }
  private all(id: string): z.infer<typeof madeSchema> {
    const r = madeSchema.safeParse(readJson(this.path(id)));
    return r.success ? r.data : {};
  }
  has(id: string, file: string): boolean {
    return existsSync(join(this.flights.folder(id), file));
  }
  view(id: string, name: string, file: string, key: string) {
    const at = join(this.flights.folder(id), file);
    const m = this.all(id)[name];
    if (!m || !existsSync(at)) return { file: null, at: 0, bytes: 0, current: false, credit: '' };
    const s = statSync(at);
    return {
      ...{ file, at: s.mtimeMs, bytes: s.size, credit: m.credit },
      current: m.key === key && m.bytes === s.size,
    };
  }
  remove(id: string, name: string, file: string): void {
    const { [name]: was, ...rest } = this.all(id);
    if (!was) return;
    rmSync(join(this.flights.folder(id), file), { force: true });
    writeWhole(this.path(id), JSON.stringify(rest));
  }
  /** Lays the music under a finished picture, and puts it in its place. */
  async finish(
    v: FlightView,
    o: {
      readonly name: string;
      readonly file: string;
      readonly key: string;
      readonly picture: string;
      readonly placed: readonly Placed[];
      readonly laid: Laid | null;
    },
    step: Step,
  ): Promise<void> {
    let made = o.picture;
    let credit = '';
    if (o.laid) {
      made = join(v.folder, 'studio', 'mix.mp4');
      credit = await this.sound.under(v, o.placed, o.laid, o.picture, made, step);
      rmSync(o.picture, { force: true });
    }
    const out = join(v.folder, o.file);
    mkdirSync(dirname(out), { recursive: true });
    try {
      renameSync(made, out);
    } catch {
      throw new Error(
        `The video is made, but ${o.file} is open in another program. Close it and try again.`,
      );
    }
    writeWhole(
      this.path(v.id),
      JSON.stringify({ ...this.all(v.id), [o.name]: { key: o.key, credit, bytes: bytes(out) } }),
    );
  }
}
