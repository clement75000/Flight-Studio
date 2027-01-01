import { expect, it } from 'vitest';
import { kitChoicesSchema, readCopy } from '@flight-studio/core';
import {
  around,
  beginning,
  named,
  nearLimit,
  partOf,
  postingNotes,
  settled,
  takes,
  tooLong,
  wholeLinks,
} from './posting';

const none = kitChoicesSchema.parse({});
const piece = readCopy(
  'youtube-x.md',
  `# My film

- Thumbnail: \`miniatures/b.jpg\`, then \`miniatures/a.jpg\`
- Category: Gaming

## Titles

1. One
2. Two by [LIVERY AUTHOR]

## Description

---
Hello, [LIVERY AUTHOR] and [SCENERY]
---

## Tags

\`\`\`
a, b
\`\`\`
`,
);

it('takes Claude’s pick until the user chooses', () => {
  expect(settled(piece, none)).toMatchObject({
    title: { text: 'One' },
    picture: 'miniatures/b.jpg',
  });
  const mine = {
    ...none,
    titles: { 'youtube-x.md': 'Two by [LIVERY AUTHOR]' },
    pictures: { 'youtube-x.md': 'miniatures/a.jpg' },
    fills: { '[LIVERY AUTHOR]': 'Ana' },
  };
  const p = settled(piece, mine);
  expect(p).toMatchObject({
    title: { text: 'Two by Ana', blanks: [] },
    picture: 'miniatures/a.jpg',
  });
  expect(p.texts[0]?.blanks).toEqual(['[SCENERY]']);
  // A choice of an earlier kit that is no longer there.
  const gone = {
    ...none,
    titles: { 'youtube-x.md': 'Old' },
    pictures: { 'youtube-x.md': 'x.jpg' },
  };
  expect(settled(piece, gone)).toMatchObject({
    title: { text: 'One' },
    picture: 'miniatures/b.jpg',
  });
});

it('offers the title the user wrote beside Claude’s', () => {
  const own = { 'youtube-x.md': ' Mine by [LIVERY AUTHOR] ' };
  const mine = { ...none, own, titles: { 'youtube-x.md': 'Mine by [LIVERY AUTHOR]' } };
  const p = settled(piece, { ...mine, fills: { '[LIVERY AUTHOR]': 'Ana' } });
  expect(p.titles.map((x) => x.text)).toEqual(['One', 'Two by Ana', 'Mine by Ana']);
  expect(p.title).toMatchObject({ text: 'Mine by Ana', own: true, count: 11, limit: 100 });
  // Emptied, Claude's first is chosen again.
  expect(settled(piece, { ...none, own: { 'youtube-x.md': ' ' } }).title?.text).toBe('One');
});

it('completes the address of the full video, and leaves other words alone', () => {
  const link = '[LINK TO THE FULL FLIGHT]';
  const to = (by: string) => wholeLinks({ [link]: by })[link];
  expect(to(' youtu.be/abc ')).toBe('https://youtu.be/abc');
  expect(to('https://youtu.be/abc')).toBe('https://youtu.be/abc');
  expect(to('')).toBe('');
  expect(to('not yet')).toBe('not yet');
  expect(wholeLinks({ '[LIVERY AUTHOR]': 'ana.com' })).toEqual({ '[LIVERY AUTHOR]': 'ana.com' });
});

it('hands over in the order YouTube asks', () => {
  expect(takes(settled(piece, none), true).map((x) => x.name)).toEqual([
    'Title',
    'Description',
    'Thumbnail',
    'Tags',
  ]);
  const social = readCopy('social.md', '# Social\n\n## Reddit\n> one\n\n## Discord\n> two\n');
  expect(takes(settled(social, none), false).map((x) => x.name)).toEqual(['Reddit', 'Discord']);
  const card = { ...social, pictures: ['miniatures/card.jpg'] };
  expect(takes(settled(card, none), false)[0]).toMatchObject({ name: 'Picture' });
});

it('keeps what Claude says beside the texts, and what the index asks to check', () => {
  const index =
    '# Kit\n\n| a | b |\n\n## Before posting (yours)\n- The livery\n\n## Order\nFilm first\n';
  const notes = postingNotes(piece, { index });
  expect(notes).toContain('Category: Gaming');
  expect(notes).toContain('- The livery');
  expect(notes).not.toMatch(/Film first|\| a|Titles|Hello/);
  expect(postingNotes({ ...piece, notes: '' }, { index: '# Kit\n\nOne film.\n' })).toBe('');
});

it('hands over tags on a plain line, and says when a film has none', () => {
  const plain = readCopy('youtube-x.md', '# X\n\n## Titles\n1. One\n\n## Tags\n\na, b c\n');
  expect(takes(settled(plain, none), true).at(-1)).toMatchObject({
    name: 'Tags',
    text: { text: 'a, b c', count: 7 },
  });
  const bare = readCopy('youtube-x.md', '# X\n\n## Titles\n1. One\n');
  const index = { index: '' };
  expect(postingNotes(plain, index)).not.toMatch(/no tags/);
  expect(postingNotes(bare, index)).toMatch(/no tags/);
  expect(postingNotes({ ...bare, file: 'social.md' }, index)).toBe('');
});

it('marks what is open, and lengths that matter', () => {
  expect(named('[LIVERY AUTHOR]')).toBe('Livery author');
  expect(
    around('By [A A], [B B] and [A A].', ['[A A]', '[B B]']).filter((x) => x.blank),
  ).toHaveLength(3);
  expect(around('No gaps', [])).toEqual([{ text: 'No gaps', blank: false }]);
  const long = (count: number, limit: number | null) => ({ label: 'x', text: '', count, limit });
  expect([nearLimit(long(81, 100)), nearLimit(long(80, 100)), nearLimit(long(9, null))]).toEqual([
    true,
    false,
    false,
  ]);
  expect([tooLong(long(101, 100)), tooLong(long(100, 100))]).toEqual([true, false]);
});

it('shows how a text begins, without what comes after its first line', () => {
  expect(beginning('\n  From Lisbon to Madeira.  \n\n0:00 Start')).toBe('From Lisbon to Madeira.');
  expect(beginning(' \n')).toBe('');
});

it('knows the tab on which each thing to post is chosen', () => {
  const list = takes(settled(piece, none), true);
  expect(Object.fromEntries(list.map((x) => [x.name, partOf(x)]))).toMatchObject({
    Title: 'title',
    Description: 'texts',
    Thumbnail: 'thumbnail',
  });
});
