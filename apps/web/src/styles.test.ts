import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// What keeps the styles one system: colours from theme.css, sizes from tokens.css, and nothing left behind.
const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
const bare = (css: string) => css.replace(/\/\*.*?\*\//gs, '');
const all = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).map((f) =>
  f.replaceAll('\\', '/'),
);
const styles = all.filter((f) => f.endsWith('.css') && f !== 'theme.css');
const sheets = styles.filter((f) => f !== 'tokens.css' && f !== 'styles.css');
const code = all.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
const script = code.map(read).join('\n');

/** `file: name: value` of every declaration, custom properties too. */
const declarations = (files: readonly string[]) =>
  files.flatMap((f) =>
    [...bare(read(f)).matchAll(/(?:^|[{;])\s*(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map(
      (m) => ({ f, name: m[1] ?? '', value: (m[2] ?? '').replace(/\s+/g, ' ').trim() }),
    ),
  );
const rules = declarations(sheets);
const wrong = (
  names: RegExp,
  bad: (value: string) => boolean,
  from: readonly { f: string; name: string; value: string }[] = rules,
) =>
  from
    .filter((d) => names.test(d.name) && bad(d.value))
    .map((d) => `${d.f}: ${d.name}: ${d.value}`);

const CODED =
  /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\(/gi;
const NAMED =
  /(?<![\w-])(?:black|white|gr[ae]y|silver|red|maroon|crimson|tomato|orange|gold|yellow|olive|lime|green|teal|cyan|aqua|blue|navy|indigo|purple|violet|magenta|fuchsia|pink|brown|beige|ivory|(?:dark|light|medium|pale|deep|dim|slate)[a-z]+|canvas(?:text)?|button(?:face|text)|highlight(?:text)?|graytext|linktext)(?![\w-])/gi;
/** What takes a colour, in a style or as an attribute of a drawing. */
const TAKES =
  /\b(?:color|background(?:Color)?|fill|stroke|border\w*|outline\w*|\w+Shadow|stopColor|stop-color|floodColor|accentColor|caretColor|fillStyle|strokeStyle)\s*[=:]\s*\{?\s*(['"`])(.*?)\1/g;

describe('colours come only from theme.css', () => {
  it('in the styles', () => {
    expect(
      wrong(/./, (v) => v.search(CODED) >= 0 || v.search(NAMED) >= 0, declarations(styles)),
    ).toEqual([]);
  });
  it.each(code)('in %s', (f) => {
    const text = read(f);
    expect(text.match(CODED) ?? []).toEqual([]);
    const given = [...text.matchAll(TAKES)].map((m) => m[2] ?? '');
    expect(given.filter((v) => v.search(NAMED) >= 0)).toEqual([]);
  });
  it('in the page itself and its early script', () => {
    for (const f of ['../index.html', '../public/theme.js']) {
      expect(read(f).match(CODED) ?? [], f).toEqual([]);
      expect(read(f), f).not.toMatch(/\bstyle=|theme-color/);
    }
  });
  it('in the icon, a file that can’t read them: it has the same values as Suite', () => {
    const suite = /\[data-theme='suite'\] \{(.*?)\}/s.exec(read('theme.css'))?.[1] ?? '';
    const used = read('../public/icon.svg').match(CODED) ?? [];
    expect(used.length).toBeGreaterThan(0);
    for (const c of used) expect(suite).toContain(`: ${c.toLowerCase()};`);
  });
});

/** Up to 3 px is a line or a nudge, not spacing. */
const loose = (v: string) =>
  [...v.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)].some((m) => Number(m[1]) > 3);
describe('sizes that repeat come only from tokens.css', () => {
  it('spacing', () => {
    expect(
      wrong(/^(?:gap|(?:row|column)-gap|padding.*|margin.*)$/, (v) => loose(v) || /\drem/.test(v)),
    ).toEqual([]);
  });
  it('corners', () => {
    expect(wrong(/radius/, (v) => loose(v) || /[\d]%/.test(v))).toEqual([]);
  });
  it('type: from the scale, or in proportion to what is around it', () => {
    // The clock of a recording is as large as the page allows.
    const clock = rules.filter(
      (d) => d.f === 'record/record.css' && /4\.5rem|3\.5rem/.test(d.value),
    );
    expect(
      wrong(
        /^font-size$/,
        (v) =>
          !/^(?:var\(--text-[\w]+\)|0|[\d.]+em|max\(var\(--text-\w+\), [\d.]+cq[wh]\))$/.test(v),
        rules.filter((d) => !clock.includes(d)),
      ),
    ).toEqual([]);
  });
  it('targets and layers', () => {
    expect(wrong(/^min-(?:height|width)$/, (v) => /^(?:44|64)px$/.test(v))).toEqual([]);
    expect(wrong(/^z-index$/, (v) => !/^var\(--layer-\w+\)$/.test(v))).toEqual([]);
  });
});

describe('layout', () => {
  it('has few breakpoints, the same everywhere', () => {
    const at = styles.flatMap((f) =>
      [...bare(read(f)).matchAll(/@(media|container page) \((max-\w+): ([^)]+)\)/g)].map(
        (m) => `${m[1]} ${m[2]} ${m[3]}`,
      ),
    );
    expect([...new Set(at)].sort()).toEqual([
      'container page max-width 1100px', // too narrow for three columns
      'container page max-width 700px', // a phone
      'container page max-width 840px', // too narrow for two columns
      'media max-height 500px', // a phone on its side
      'media max-width 1700px', // the flight's own bar is in it
      'media max-width 640px', // these are the top bar's, which is as wide as the window
      'media max-width 700px',
      'media max-width 800px',
      'media max-width 960px',
    ]);
  });
  it('measures the window with its bars in mind, and names the start and the end of a line', () => {
    expect(wrong(/./, (v) => /\d(?:vh|lvh|svh)\b/.test(v))).toEqual([]);
    expect(wrong(/^(?:margin|padding|border)-(?:left|right|top|bottom)/, () => true)).toEqual([]);
    expect(wrong(/^text-align$/, (v) => /left|right/.test(v))).toEqual([]);
  });
});

describe('nothing is left behind', () => {
  const names = (text: string, of: RegExp) =>
    new Set([...text.matchAll(of)].map((m) => m[1] ?? ''));
  const css = styles.map((f) => bare(read(f))).join('\n');
  const themed = bare(read('theme.css'));
  it('every name used exists, and every name is used', () => {
    const made = names(`${themed}\n${css}\n${script}`, /(--[\w-]+)['"]?\s*:/g);
    const used = names(`${themed}\n${css}\n${script}`, /var\((--[\w-]+)/g);
    expect([...used].filter((n) => !made.has(n))).toEqual([]);
    expect([...made].filter((n) => !used.has(n))).toEqual([]);
  });
  it('every class of the styles is given by the app', () => {
    const selectors = css.replace(/\{[^{}]*\}/g, '{}');
    const given = (c: string) =>
      c === 'active' || // NavLink gives it
      new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(script) ||
      (c.startsWith('at-') && script.includes('at-${place}'));
    expect([...names(selectors, /\.([a-z][\w-]*)/g)].filter((c) => !given(c))).toEqual([]);
  });
  it('every style file is loaded', () => {
    const loaded = [...names(read('styles.css'), /@import '\.\/([^']+)' layer\(/g)];
    expect(loaded.sort()).toEqual([...sheets, 'theme.css', 'tokens.css'].sort());
  });
});
