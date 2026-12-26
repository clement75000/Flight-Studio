import { expect, it } from 'vitest';
import {
  FIRST_FORMATS,
  formatSchema,
  newFormatId,
  settingsSchema,
  shapeOf,
  type Cut,
} from './index';

it('begins with two formats, and lets the user have none', () => {
  for (const f of FIRST_FORMATS) expect(formatSchema.safeParse(f).success).toBe(true);
  expect(settingsSchema.parse({}).formats).toEqual(FIRST_FORMATS);
  expect(settingsSchema.parse({ formats: [] }).formats).toEqual([]);
  expect(
    formatSchema.safeParse({ id: newFormatId(), name: 'Bush trip', text: 'Low.' }).success,
  ).toBe(true);
  expect(formatSchema.safeParse({ id: 'x', name: ' ', text: 'Low.' }).success).toBe(false);
});
it('says the shape of a cut, and nothing of this one flight', () => {
  const cut: Cut = {
    intro: { seg: 'a', in: 0, out: 6, title: 'Lisbon' },
    clips: [
      { id: 'c1', seg: 'a', in: 10, out: 40, phase: 'Taxi', speed: 3 },
      { id: 'c2', seg: 'a', in: 60, out: 90, phase: 'Landing', title: 'Madeira' },
    ],
    outro: { seg: 'a', in: 100, out: 108, title: 'Welcome' },
  };
  const text = shapeOf(cut);
  expect(text).toContain('in 2 clips of about');
  expect(text).toMatch(/Taxi 2\d%, Landing 7\d%/);
  expect(text).toContain('Titles on 1 of the 2 clips.');
  expect(text).toContain('1 of the 2 clips is sped up.');
  expect(text).not.toMatch(/Lisbon|Madeira/);
});
