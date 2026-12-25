import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Move } from '@flight-studio/core';
import { commandText } from './shot-director';

const takeSchema = z.looseObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  title: z.string().min(1).max(60),
  description: z.string().max(280).default(''),
  tags: z.array(z.string()).default([]),
  when: z
    .object({
      onGround: z.boolean().optional(),
      minGroundSpeedKt: z.number().optional(),
      maxGroundSpeedKt: z.number().optional(),
      aircraft: z.array(z.string()).optional(),
    })
    .default({}),
  shots: z.array(z.looseObject({ kind: z.string(), durationSec: z.number().positive() })).min(1),
});
/** A move, and the take Shot Director plays for it, as its file has it. */
export interface Found {
  readonly move: Move;
  readonly take: unknown;
}

/** The camera moves in these folders of packs. The add-on's own come before other packs. */
export function readMoves(folders: readonly string[]): Map<string, Found> {
  const out = new Map<string, Found>();
  for (const dir of folders)
    for (const file of list(dir).sort((a, b) => Number(b === OWN) - Number(a === OWN)))
      for (const take of takesOf(join(dir, file))) {
        const r = takeSchema.safeParse(take);
        // The panel picks each aircraft's own views before it plays one; from here they could be the wrong ones.
        if (!r.success || out.has(r.data.id) || r.data.shots.some((s) => s.kind === 'view'))
          continue;
        try {
          commandText(0, { op: 'play', take });
        } catch {
          continue;
        }
        const { id, title, description, tags, when, shots } = r.data;
        const seconds = shots.reduce((a, s) => a + s.durationSec, 0);
        out.set(id, { move: { id, title, description, tags, when, seconds }, take });
      }
  return out;
}
const OWN = 'built-in.sdpack';
const list = (dir: string): string[] => {
  try {
    return readdirSync(dir).filter((n) => n.endsWith('.sdpack'));
  } catch {
    return [];
  }
};
const takesOf = (file: string): unknown[] => {
  try {
    const d = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { takes?: unknown };
    return Array.isArray(d.takes) ? d.takes : [];
  } catch {
    return [];
  }
};

/** Where the installed add-on keeps its takes: MSFS 2020 and 2024, from Steam or the Microsoft Store. */
export function moveFolders(): string[] {
  const given = process.env['FS_TAKES'];
  if (given) return [given];
  const roaming = process.env['APPDATA'] ?? '';
  const local = process.env['LOCALAPPDATA'] ?? '';
  return [
    join(roaming, 'Microsoft Flight Simulator'),
    join(local, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache'),
    join(roaming, 'Microsoft Flight Simulator 2024'),
    join(local, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache'),
  ].flatMap((d) => {
    try {
      const m = /^\s*InstalledPackagesPath\s+"([^"]+)"/m.exec(
        readFileSync(join(d, 'UserCfg.opt'), 'utf8'),
      );
      return m?.[1] ? [join(m[1], 'Community', 'shot-director', 'takes')] : [];
    } catch {
      return [];
    }
  });
}
