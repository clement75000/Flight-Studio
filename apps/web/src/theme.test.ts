import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, 'theme.css'), 'utf8');
const colours: Record<string, string | undefined> = Object.fromEntries<string | undefined>(
  [...css.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1] ?? '', m[2]]),
);
const light = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [light(colours[a]!), light(colours[b]!)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

it.each([
  ['ink', 'suite', 4.5],
  ['ink', 'panel', 4.5],
  ['ink', 'well', 4.5],
  ['ink', 'key', 4.5],
  ['ink', 'key-down', 4.5],
  ['quiet', 'suite', 4.5],
  ['quiet', 'panel', 4.5],
  ['quiet', 'well', 4.5],
  ['on-light', 'ink', 4.5],
  ['on-light', 'pencil', 4.5],
  ['pencil', 'suite', 4.5],
  ['pencil', 'panel', 4.5],
  ['on-light', 'record', 4],
  ['edge', 'well', 3],
  ['edge', 'panel', 3],
  ['record', 'suite', 3],
  ['record', 'well', 3],
])('%s on %s reads at %f:1', (a, b, least) => {
  expect(contrast(a, b)).toBeGreaterThanOrEqual(least);
});

it('keeps every colour in theme.css', () => {
  const files = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(
    (f) => /\.(css|tsx?)$/.test(f) && !/theme/.test(f),
  );
  for (const f of files)
    expect(
      readFileSync(join(import.meta.dirname, f), 'utf8').match(
        /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/gi,
      ) ?? [],
      f,
    ).toEqual([]);
});
