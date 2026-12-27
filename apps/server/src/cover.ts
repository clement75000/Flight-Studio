import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '@flight-studio/media';
import type { Config } from './config';
import type { Flights } from './flights';

/** Makes the large picture of a flight when it is asked for: one frame, one flight at a time. */
export class Covers {
  private last: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}

  /** Its path in the flight's folder; the small poster while it can't be made. `still`: nothing may run now. */
  async file(id: string, still: () => boolean): Promise<string | null> {
    const there = () => (existsSync(join(this.flights.folder(id), COVER)) ? COVER : null);
    if (!there() && !still()) {
      const made = this.last.then(() => (there() || still() ? undefined : this.make(id)));
      this.last = made.catch(() => {});
      await this.last;
    }
    return there() ?? this.flights.summary(id).poster;
  }

  private async make(id: string): Promise<void> {
    const dir = this.flights.folder(id);
    const frame = this.flights.coverFrame(id);
    const from =
      frame &&
      [`segments/${frame.seg}.game.mp4`, `studio/takes/${frame.seg}.proxy.mp4`].find((f) =>
        existsSync(join(dir, f)),
      );
    if (!from) return;
    const part = join(dir, 'studio', 'cover.part.jpg');
    await run(this.config.tools.ffmpeg, [
      ...['-v', 'error', '-y', '-ss', frame.at.toFixed(2), '-i', join(dir, from)],
      ...['-frames:v', '1', '-vf', "scale='min(1920,iw)':-2", '-q:v', '3', '-update', '1', part],
    ]);
    renameSync(part, join(dir, COVER));
  }
}
export const COVER = 'studio/cover.jpg';
