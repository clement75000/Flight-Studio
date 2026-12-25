import { readFileSync, readdirSync } from 'node:fs';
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
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** What is written on what (4.5:1), and what must be seen against what (3:1). */
const TEXT: Record<string, string[]> = {
  ink: ['suite', 'panel', 'well', 'key', 'key-down', 'picked', 'lit', 'unlit'],
  quiet: ['suite', 'panel', 'well', 'picked'],
  'on-ink': ['ink'],
  'on-pencil': ['pencil'],
  'on-record': ['record'],
  'on-screen': ['screen', 'caption'],
};
const SEEN: Record<string, string[]> = {
  edge: ['suite', 'panel', 'well'],
  focus: ['suite', 'panel', 'well'],
  ink: ['key'],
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
  it('is neutral grey but for yellow and red', () => {
    for (const [name, value] of t)
      if (value.startsWith('#') && !/^(pencil|record)/.test(name)) {
        const c = parts(value);
        expect(Math.max(...c) - Math.min(...c), name).toBeLessThanOrEqual(10);
      }
  });
  it('tells the browser whether it is dark, for its own controls', () => {
    expect(block(theme)).toContain(`color-scheme: ${theme === 'light' ? 'light' : 'dark'};`);
  });
});

const files = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(
  (f) => /\.(css|tsx?)$/.test(f) && !/^theme\.(css|test\.ts)$/.test(f),
);
const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
it('keeps every colour in theme.css', () => {
  for (const f of files)
    expect(read(f).match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/gi) ?? [], f).toEqual([]);
});
it('uses only names that theme.css has', () => {
  const known = tokens('suite');
  for (const f of files) {
    const text = read(f);
    const own = new Set([...text.matchAll(/(--[\w-]+)['"]?\s*:/g)].map((m) => m[1]));
    const used = [...text.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? '');
    expect(
      used.filter((n) => !known.has(n.slice(2)) && !own.has(n)),
      f,
    ).toEqual([]);
  }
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
