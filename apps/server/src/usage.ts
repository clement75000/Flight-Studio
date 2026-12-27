import { statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  limitsIn,
  monthCost,
  planLimitSchema,
  spentRowSchema,
  usageReport,
  usualCosts,
  type Period,
  type PlanLimit,
  type Source,
  type SpentRow,
  type UsageOnly,
  type UsageReport,
  type UsageSort,
  type UsualCosts,
} from '@flight-studio/core';
import { readJson, writeWhole, type Config } from './config';
import { readLines, type Flights } from './flights';

const limitsFile = (data: string) => join(data, 'limits.json');
function readLimits(data: string): PlanLimit[] {
  const r = z.array(planLimitSchema).safeParse(readJson(limitsFile(data)));
  return r.success ? r.data : [];
}
/** Keeps what a line of Claude Code's stream says of the plan's limits. It never stops the request it came with. */
export function keepLimits(data: string, event: unknown): void {
  const now = limitsIn(event, Date.now());
  if (!now.length) return;
  try {
    const old = readLimits(data).filter((l) => !now.some((n) => n.kind === l.kind));
    writeWhole(limitsFile(data), JSON.stringify([...now, ...old], null, 2));
  } catch {
    /* told again with a later request */
  }
}

/** What Claude used in the flights that exist now. The flights' own files are the truth: there is no other ledger. */
export class Usage {
  private readonly read = new Map<string, { stamp: string; rows: SpentRow[] }>();
  constructor(
    private readonly config: Config,
    private readonly flights: Flights,
  ) {}

  /** Read again only when it changed: a year of flights is then one `stat` each. */
  private rows(file: string): SpentRow[] {
    let stamp: string;
    try {
      const s = statSync(file);
      stamp = `${s.mtimeMs} ${s.size}`;
    } catch {
      this.read.delete(file);
      return [];
    }
    const had = this.read.get(file);
    if (had?.stamp === stamp) return had.rows;
    const rows = readLines(file, spentRowSchema);
    this.read.set(file, { stamp, rows });
    return rows;
  }
  private sources(): Source[] {
    const next = this.rows(join(this.config.data, 'next', 'studio', 'spent.jsonl'));
    return [
      ...(next.length ? [{ flight: null, title: 'The next flight', rows: next }] : []),
      ...this.flights.ids().flatMap((id) => {
        const rows = this.rows(join(this.config.library, id, 'studio', 'spent.jsonl'));
        return rows.length ? [{ flight: id, title: this.flights.meta(id).title, rows }] : [];
      }),
    ];
  }

  report(period: Period, only: UsageOnly = {}, sort: UsageSort = 'newest'): UsageReport {
    const now = Date.now();
    const sources = this.sources();
    return {
      ...usageReport(sources, period, now, only, sort),
      limits: readLimits(this.config.data),
      month: { cost: monthCost(sources, now), warnAt: this.config.settings.monthly },
    };
  }
  usual(now = Date.now()): UsualCosts {
    const sources = this.sources();
    return {
      kinds: usualCosts(sources),
      month: { cost: monthCost(sources, now), warnAt: this.config.settings.monthly },
    };
  }
}
