import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import {
  cameraOf,
  effectsSchema,
  effectState,
  layout,
  playsAt,
  withIdeas,
  type Effect,
  type EffectFile,
  type EffectIdea,
  type Effects as Chosen,
  type EffectsView,
  type FlightView,
} from '@flight-studio/core';
import { duration, type SoundCue } from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused } from './refused';
import type { Sound } from './sound';

/** Sound effects: what to look for, the user's files, and where they play in the film (ADR 0015). */
export class Effects {
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
    private readonly sound: Sound,
  ) {}
  private path(id: string): string {
    return join(this.flights.folder(id), 'studio', 'effects.json');
  }
  chosen(id: string): Chosen {
    const r = effectsSchema.safeParse(readJson(this.path(id)) ?? {});
    return r.success ? r.data : effectsSchema.parse({});
  }
  save(id: string, effects: Chosen): void {
    if (new Set(effects.list.map((e) => e.id)).size !== effects.list.length)
      throw new Refused(422, 'Two effects have the same name. Load the page again.');
    writeWhole(this.path(id), JSON.stringify(effects, null, 2));
  }
  bring(id: string, ideas: readonly EffectIdea[]): void {
    const now = this.chosen(id);
    this.save(id, { ...now, list: withIdeas(now.list, ideas) });
  }
  private files(id: string): EffectFile[] {
    const home = join(this.flights.folder(id), 'music', 'effects');
    return this.sound
      .audioIn(home)
      .map((name) => ({
        ...{ name, file: `music/effects/${name}`, at: statSync(join(home, name)).mtimeMs },
      }))
      .sort((a, b) => b.at - a.at);
  }
  view(id: string): EffectsView {
    const v = this.flights.view(id);
    const effects = this.chosen(id);
    const files = this.files(id);
    const film = v.cut ? layout(v.cut, cameraOf(v.takes)) : [];
    const names = new Set(files.map((f) => f.name));
    return {
      effects,
      files,
      states: Object.fromEntries(
        effects.list.map((e) => [e.id, effectState(e, film, names, effects.terms)]),
      ),
      missing: this.sound.missing(),
    };
  }

  /** What has a file that may be used, wherever it plays. */
  private ready(id: string): (Effect & { of: EffectFile })[] {
    const { list, terms } = this.chosen(id);
    const files = new Map(this.files(id).map((f) => [f.name, f]));
    return list.flatMap((e) => {
      const of = e.file === null ? undefined : files.get(e.file);
      return of && Object.hasOwn(terms, of.name) ? [{ ...e, of }] : [];
    });
  }
  /** Names what is laid on the film; empty when nothing is. */
  stamp(id: string): string {
    const { terms } = this.chosen(id);
    const what = this.ready(id).map((e) => [
      ...[e.of.name, e.of.at, terms[e.of.name], e.role, e.clip],
      ...[e.after, e.from, e.seconds, e.gain],
    ]);
    if (!what.length) return '';
    return createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
  }
  /** What a render lays on the film: where they play in this cut, and the credits they ask for. */
  plan(v: FlightView): { stamp: string; cues: SoundCue[]; credits: string[] } {
    const stamp = this.stamp(v.id);
    if (!v.cut) return { stamp, cues: [], credits: [] };
    const film = layout(v.cut, cameraOf(v.takes));
    const { terms } = this.chosen(v.id);
    const playing = this.ready(v.id).flatMap((e) => {
      const on = playsAt(e, film);
      return on ? [{ e, on }] : [];
    });
    return {
      stamp,
      cues: playing
        .map(({ e, on }) => ({
          id: e.name,
          file: join(v.folder, e.of.file),
          role: e.role === 'background' ? ('ambience' as const) : ('accent' as const),
          ...{ at: on.at, from: e.from, gain: e.gain },
          ...(on.seconds === null ? {} : { for: on.seconds }),
        }))
        .sort((a, b) => a.at - b.at),
      credits: [
        ...new Set(
          playing.flatMap(({ e }) => {
            const t = terms[e.of.name];
            return t?.licence === 'cc-by' ? [t.credit] : [];
          }),
        ),
      ],
    };
  }
  /** What can't be mixed, before a long render finds out. */
  async check(cues: readonly SoundCue[]): Promise<void> {
    for (const c of cues) {
      const seconds = await duration(this.config.tools, c.file).catch(() => 0);
      if (c.from >= seconds - 0.05)
        throw new Refused(
          409,
          `“${c.id}” starts ${c.from} s into its sound, which lasts ${seconds.toFixed(1)} s. Change that on the Sound page.`,
        );
    }
  }
}
