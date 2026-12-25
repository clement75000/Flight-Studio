import { expect, it } from 'vitest';
import { inline, markdown, type Block, type Inline } from './parse';

const plain = (x: Inline | Block): string =>
  'text' in x
    ? x.text
    : 'items' in x
      ? x.items.flat().map(plain).join(' ')
      : 'of' in x
        ? x.of.map(plain).join('')
        : '';

it('reads what Claude writes', () => {
  const b = markdown(
    [
      '## The **middle**',
      '',
      'Two lines',
      'of one paragraph.',
      '',
      '1. First',
      '   - inside',
      '   - again',
      '2. Second',
      '',
      '- [x] done',
      '',
      '| Part | Seconds |',
      '| :-- | --: |',
      '| Taxi \\| gate | `3` |',
      '| Short |',
      '',
      '> quoted',
      '> - too',
      '',
      '---',
      '```js',
      '# not a heading <b>',
      '```',
    ].join('\n'),
  );
  expect(b.map((x) => x.t)).toEqual([
    'heading',
    'text',
    'list',
    'list',
    'table',
    'quote',
    'rule',
    'code',
  ]);
  expect(b[2]).toMatchObject({
    start: 1,
    items: [[{ t: 'text' }, { t: 'list' }], [{ t: 'text' }]],
  });
  expect(b[4]).toMatchObject({
    rows: [
      [[{ text: 'Taxi | gate' }], [{ t: 'code', text: '3' }]],
      [[{ text: 'Short' }], []],
    ],
  });
  expect(b[7]).toEqual({ t: 'code', text: '# not a heading <b>' });
});

it('marks words, and leaves alone what only looks like a mark', () => {
  expect(inline('a **b *c* d** e')).toMatchObject([
    { text: 'a ' },
    { t: 'bold', of: [{ text: 'b ' }, { t: 'italic' }, { text: ' d' }] },
    { text: ' e' },
  ]);
  expect(inline('*a **b** c*')).toMatchObject([{ t: 'italic', of: [{}, { t: 'bold' }, {}] }]);
  for (const s of ['2 * 3 * 4', 'edl_file_name', '**open', 'a ` b', '[a] (b)', '5 < 6 > 4', '****'])
    expect(inline(s).map(plain).join(''), s).toBe(s);
  expect(inline('``a ` b``')).toEqual([{ t: 'code', text: 'a ` b' }]);
  expect(inline('\\*not\\*')).toEqual([{ t: 'text', text: '*not*' }]);
});

it('opens only web pages, and shows no page or picture of its own', () => {
  expect(inline('[a](https://example.com/x "t") https://b.example/y.')).toMatchObject([
    { t: 'link', href: 'https://example.com/x', host: 'example.com', text: 'a' },
    { text: ' ' },
    { t: 'link', href: 'https://b.example/y' },
    { text: '.' },
  ]);
  for (const s of [
    '[a](javascript:alert(1))',
    '[a](JaVaScRiPt:x)',
    '[a](data:text/html,x)',
    '[a](file:///c:/x)',
    '[a](//evil.example)',
    '[a](/api/state)',
    '[a](https://user:pass@evil.example)',
    '![a](data:image/png;base64,x)',
  ])
    expect(
      inline(s).some((x) => x.t === 'link'),
      s,
    ).toBe(false);
  expect(inline('![map](https://evil.example/p.png)')).toMatchObject([{ t: 'link', text: 'map' }]);
  expect(markdown('<img src=x onerror=alert(1)>')).toEqual([
    { t: 'text', of: [{ t: 'text', text: '<img src=x onerror=alert(1)>' }] },
  ]);
});

it('is quick on odd text', () => {
  const start = performance.now();
  for (const s of ['[', '*', '**a', '`', '_', '![', '> ', '- ', '|', '<h', '1. ', '|-', '-'])
    for (const text of [s.repeat(20_000), `${s}\n`.repeat(20_000)]) markdown(text);
  expect(performance.now() - start).toBeLessThan(8000);
});
