import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { CHOICES, readChoice, STORED, themeOf, THEMES, type Theme } from './shared/theme';

const css = readFileSync(join(import.meta.dirname, 'theme.css'), 'utf8').replace(
  /\/\*.*?\*\//gs,
  '',
);
const block = (theme: Theme) =>
  new RegExp(`\\[data-theme='${theme}'\\] \\{(.*?)\\}`, 's').exec(css)?.[1] ?? '';
const tokens = (theme: Theme) =>
  new Map([...block(theme).matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (hex: string) => {
  const [r = 0, g = 0, b = 0] = parts(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Where a colour is on the wheel, in degrees. */
const hue = (hex: string) => {
  const [r = 0, g = 0, b = 0] = parts(hex);
  return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
};
const apart = (a: string, b: string) => {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 360 - d);
};
const tint = (hex: string) => Math.max(...parts(hex)) - Math.min(...parts(hex));
const NEUTRAL: readonly Theme[] = ['suite', 'night', 'light', 'contrast'];
const LIGHT: readonly Theme[] = ['light', 'sky', 'dawn'];

const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** What is written on what (4.5:1), and what must be seen against what (3:1). */
const TEXT: Record<string, string[]> = {
  ink: ['suite', 'panel', 'well', 'key', 'key-down', 'picked', 'lit', 'unlit'],
  quiet: ['suite', 'panel', 'well', 'picked'],
  'on-ink': ['ink'],
  'on-accent': ['accent'],
  'on-pencil': ['pencil'],
  'on-record': ['record'],
  'on-screen': ['screen', 'caption'],
};
const SEEN: Record<string, string[]> = {
  edge: ['suite', 'panel', 'well'],
  focus: ['suite', 'panel', 'well'],
  ink: ['key'],
  accent: ['suite', 'panel', 'well', 'picked'],
  'pencil-line': ['suite', 'panel', 'well'],
  'record-mark': ['suite', 'panel', 'well', 'picked'],
};

describe.each(THEMES)('the %s theme', (theme) => {
  const t = tokens(theme);
  const pairs = [
    ...Object.entries(TEXT).flatMap(([a, on]) => on.map((b) => [a, b, 4.5] as const)),
    ...Object.entries(SEEN).flatMap(([a, on]) => on.map((b) => [a, b, 3] as const)),
  ];
  it.each(pairs)('shows %s on %s at %f:1', (a, b, least) => {
    expect(contrast(t.get(a) ?? '', t.get(b) ?? '')).toBeGreaterThanOrEqual(least);
  });
  it('has the same names as Suite, and the same black picture', () => {
    expect([...t.keys()]).toEqual([...tokens('suite').keys()]);
    for (const name of ['screen', 'on-screen', 'caption'])
      expect(t.get(name)).toBe(tokens('suite').get(name));
    expect(t.get('screen')).toBe('#000000');
  });
  it.runIf(NEUTRAL.includes(theme))('is neutral grey but for yellow and red', () => {
    for (const [name, value] of t)
      if (value.startsWith('#') && !/^(pencil|record)/.test(name))
        expect(tint(value), name).toBeLessThanOrEqual(10);
  });
  it.skipIf(NEUTRAL.includes(theme))('leaves yellow to Claude and red to recording', () => {
    for (const name of ['accent', 'suite', 'panel', 'well', 'key', 'picked'])
      if (name === 'accent' || tint(t.get(name) ?? '') > 10)
        for (const kept of ['pencil', 'record'])
          expect(
            apart(t.get(name) ?? '', t.get(kept) ?? ''),
            `${name} and ${kept}`,
          ).toBeGreaterThan(45);
  });
  it('draws a line around a panel', () => {
    expect(t.get('panel-edge')).toMatch(/^#/);
    for (const on of ['suite', 'panel'])
      expect(contrast(t.get('panel-edge') ?? '', t.get(on) ?? '')).toBeGreaterThan(1.2);
  });
  it('tells the browser whether it is dark, for its own controls', () => {
    expect(block(theme)).toContain(`color-scheme: ${LIGHT.includes(theme) ? 'light' : 'dark'};`);
  });
});

it('shows before the first paint what the page shows after', () => {
  const early = readFileSync(join(import.meta.dirname, '../public/theme.js'), 'utf8');
  for (const stored of [...CHOICES, null, 'gone'])
    for (const on of [[], ['light'], ['more'], ['light', 'more']]) {
      const asks = (query: string) => on.some((x) => query.endsWith(`: ${x})`));
      const dataset: { theme?: string } = {};
      runInNewContext(early, {
        document: { documentElement: { dataset } },
        localStorage: { getItem: (k: string) => (k === STORED ? stored : null) },
        matchMedia: (query: string) => ({ matches: asks(query) }),
      });
      expect(dataset.theme, `${stored} ${on.join()}`).toBe(themeOf(readChoice(stored), asks));
    }
});
