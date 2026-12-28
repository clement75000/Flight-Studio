import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  cameraOf,
  effectsSchema,
  effectState,
  layout,
  playsAt,
  soundChange,
  stillThere,
  withIdeas,
  withSoundChanges,
  type Effect,
  type EffectFile,
  type EffectIdea,
  type Effects as Chosen,
  type EffectsView,
  type Heard,
  type FlightView,
  type Placed,
  type SoundChange,
  type SoundOp,
} from '@flight-studio/core';
import { duration, hearSound, type SoundCue } from '@flight-studio/media';
import { readJson, writeWhole, type Config } from './config';
import type { Flights } from './flights';
import { Refused } from './refused';
import type { Sound } from './sound';

/** A sound in the film, as Claude is told of it in a conversation. */
export interface Laid extends Heard {
  readonly effect: Effect;
  /** When it plays, in seconds of the film: from, to. Null is to the end of its file. */
  readonly film: readonly (readonly [number, number | null])[];
}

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
  /** What the user changed on the page. A sound that they want back in the film may be placed by itself again. */
  change(id: string, to: Chosen): void {
    const back = Object.keys(this.chosen(id).left).filter((n) => !Object.hasOwn(to.left, n));
    this.save(id, to);
    const asked = this.asked(id);
    const rest = asked.filter((a) => !back.some((n) => a.endsWith(` ${n}`)));
    if (rest.length !== asked.length) writeWhole(this.askedPath(id), JSON.stringify(rest));
  }
  private askedPath(id: string): string {
    return join(this.flights.folder(id), 'studio', 'effects-asked.json');
  }
  private asked(id: string): string[] {
    return z
      .array(z.string())
      .catch([])
      .parse(readJson(this.askedPath(id)));
  }
  bring(id: string, ideas: readonly EffectIdea[]): void {
    const now = this.chosen(id);
    this.save(id, { ...now, list: withIdeas(now.list, ideas) });
  }
  /** Files the user said may be used, that play nowhere yet and were not left out. */
  unplaced(id: string): EffectFile[] {
    const { list, terms, left } = this.chosen(id);
    return this.files(id).filter(
      (f) =>
        Object.hasOwn(terms, f.name) &&
        !Object.hasOwn(left, f.name) &&
        !list.some((e) => e.file === f.name),
    );
  }
  /** Whether Claude is to be asked by itself: once for each file, so that a failure is not paid for again. */
  begin(id: string): boolean {
    const before = this.asked(id);
    const now = this.unplaced(id).map((f) => `${f.at} ${f.name}`);
    if (now.every((n) => before.includes(n))) return false;
    writeWhole(this.askedPath(id), JSON.stringify([...new Set([...before, ...now])]));
    return true;
  }
  /** Every file that may be used, to be placed anew. What was left out stays out until the user wants it back. */
  all(id: string): EffectFile[] {
    const { terms, left } = this.chosen(id);
    return this.files(id).filter(
      (f) => Object.hasOwn(terms, f.name) && !Object.hasOwn(left, f.name),
    );
  }
  async hear(
    id: string,
    files: readonly EffectFile[],
    signal: AbortSignal,
  ): Promise<Map<string, Heard>> {
    const out = new Map<string, Heard>();
    for (const f of files)
      out.set(
        f.name,
        await hearSound(this.config.tools, join(this.flights.folder(id), f.file), signal).catch(
          (e: unknown) => {
            if (signal.aborted) throw e;
            return { seconds: 0, heard: [] };
          },
        ),
      );
    return out;
  }
  private readonly known = new Map<string, Heard>();
  /** Measured once for each file. */
  private async heard(id: string, f: EffectFile, signal: AbortSignal): Promise<Heard> {
    const key = `${id} ${f.at} ${f.name}`;
    const had = this.known.get(key);
    if (had) return had;
    const got = (await this.hear(id, [f], signal)).get(f.name) ?? { seconds: 0, heard: [] };
    if (got.heard.length) this.known.set(key, got);
    return got;
  }
  /** The sounds of the film, for a conversation about it. */
  async laid(id: string, film: readonly Placed[], signal: AbortSignal): Promise<Laid[]> {
    const out: Laid[] = [];
    for (const { of, ...effect } of this.ready(id))
      out.push({
        effect,
        ...(await this.heard(id, of, signal)),
        film: playsAt(effect, film).map((p) => [
          p.at,
          p.seconds === null ? null : p.at + p.seconds,
        ]),
      });
    return out;
  }
  /** What Claude proposes for them, as it can be played: one change for each sound, and none that does nothing. */
  async proposed(
    id: string,
    ops: readonly SoundOp[],
    film: readonly Placed[],
    signal: AbortSignal,
  ): Promise<SoundChange[]> {
    const out: SoundChange[] = [];
    for (const { of, ...effect } of this.ready(id)) {
      const op = ops.find((o) => o.sound === effect.id);
      const change = op && soundChange(effect, op, film, await this.heard(id, of, signal));
      if (change) out.push(change);
    }
    return out;
  }
  /** Makes the changes the user accepted: all of them, or none. */
  accept(id: string, changes: readonly SoundChange[]): void {
    if (!changes.length) return;
    const now = this.chosen(id);
    const gone = changes.find((c) => !stillThere(now, c));
    if (gone)
      throw new Refused(
        409,
        `“${gone.was.name}” was placed again or left out since Claude proposed this. Untick its change, or ask Claude again.`,
      );
    this.save(id, withSoundChanges(now, changes));
  }
  /** After a file is gone: what played it is an idea again, and another of that name is asked about again. */
  forget(id: string, name: string): void {
    const { list, terms, left } = this.chosen(id);
    const others = <T>(of: Readonly<Record<string, T>>) =>
      Object.fromEntries(Object.entries(of).filter(([n]) => n !== name));
    if (!Object.hasOwn(terms, name) && !list.some((e) => e.file === name)) return;
    this.save(id, {
      list: list.map((e) =>
        e.file === name
          ? { ...e, file: null, places: e.places.map((p) => ({ ...p, from: 0, seconds: null })) }
          : e,
      ),
      terms: others(terms),
      left: others(left),
    });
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
      ...[e.of.name, e.of.at, terms[e.of.name], e.role],
      ...e.places.flatMap((p) => [p.clip, p.after, p.from, p.seconds]),
      e.gain,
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
      return on.length ? [{ e, on }] : [];
    });
    return {
      stamp,
      cues: playing
        .flatMap(({ e, on }) =>
          on.map((p) => ({
            id: e.name,
            file: join(v.folder, e.of.file),
            role: e.role === 'once' ? ('accent' as const) : ('ambience' as const),
            ...{ at: p.at, from: p.from, gain: e.gain },
            ...(p.seconds === null ? {} : { for: p.seconds }),
          })),
        )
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
