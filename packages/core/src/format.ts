import { z } from 'zod';
import type { Cut } from './edl';
import { filmSeconds, layout, type CameraChanges } from './film';

/** A kind of film the user makes again and again, in words Claude keeps to. */
export const FORMAT = { name: 40, text: 1500, most: 20 } as const;
export const formatSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().trim().min(1).max(FORMAT.name),
  text: z.string().trim().min(1).max(FORMAT.text),
});
export type Format = z.infer<typeof formatSchema>;

/** Two to begin with. They are the user's to change or remove. */
export const FIRST_FORMATS: Format[] = [
  {
    id: 'airline-route',
    name: 'Airline route',
    text: `From gate to gate, 8 to 12 minutes, at the calm pace of an airline day.
Open on the aircraft at the stand, with the two cities as the title.
Short taxi, the whole takeoff, one or two views of the climb.
The cruise is brief: the light, the wing, the land below. Speed it up rather than leave it out.
The approach is the longest part, and the landing is shown whole.
End parked at the gate.`,
  },
  {
    id: 'scenic-hop',
    name: 'Scenic hop',
    text: `A short flight for the views, 3 to 5 minutes.
Open on the best landscape of the flight, not on the ground.
Takeoff in one or two clips, no taxi.
Most of the film is outside, low over the land, each place named once in a title.
Few words on the picture. The landing is short, and the film ends on a calm view.`,
  },
];
export const newFormatId = (now = Date.now()): string => `format-${now.toString(36)}`;

const minutes = (s: number) =>
  s < 90 ? `${Math.round(s)} seconds` : `${Math.round((s / 60) * 2) / 2} minutes`;
/** What can be said of a cut that would hold for another flight, as a start for a format. */
export function shapeOf(cut: Cut, camera: CameraChanges = {}): string {
  const placed = new Map(layout(cut, camera).map((p) => [p.id, p.to - p.from]));
  const long = (id: string) => placed.get(id) ?? 0;
  const n = cut.clips.length;
  const all = cut.clips.reduce((s, c) => s + long(c.id), 0);
  const parts = new Map<string, number>();
  for (const c of cut.clips)
    if (c.phase) parts.set(c.phase, (parts.get(c.phase) ?? 0) + long(c.id));
  const shares = [...parts].map(
    ([name, s]) => `${name} ${Math.max(1, Math.round((s / (all || 1)) * 100))}%`,
  );
  const titled = cut.clips.filter((c) => c.title).length;
  const fast = cut.clips.filter((c) => (c.speed ?? 1) > 1).length;
  return [
    `About ${minutes(filmSeconds(cut, camera))}, in ${n} ${n === 1 ? 'clip' : `clips of about ${Math.round(all / (n || 1))} seconds`}.`,
    `The opening takes ${Math.round(long('intro'))} seconds and the ending ${Math.round(long('outro'))}.`,
    shares.length > 1 && `In this order, with its share of the film: ${shares.join(', ')}.`,
    titled ? `Titles on ${titled} of the ${n} clips.` : 'No titles on the clips.',
    fast > 0 && `${fast} of the ${n} clips ${fast === 1 ? 'is' : 'are'} sped up.`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, FORMAT.text);
}
