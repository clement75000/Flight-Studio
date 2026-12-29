import { expect, it } from 'vitest';
import { postedLinkSchema, videoOf } from './posted';
import type { Kit } from './api';

it('takes an address on the web, typed whole or not, or none', () => {
  const read = (x: string) => postedLinkSchema.safeParse(x).data;
  expect(read(' youtu.be/abc ')).toBe('https://youtu.be/abc');
  expect(read('https://youtu.be/abc')).toBe('https://youtu.be/abc');
  expect(read('youtube.com?v=1')).toBe('https://youtube.com?v=1');
  expect(read('')).toBe('');
  for (const bad of ['javascript:alert(1)', 'file:///C:/x', 'my video', 'https://'])
    expect(read(bad), bad).toBeUndefined();
});

it('knows which video a post is for', () => {
  const kit = {
    pieces: ['youtube-x.md', 'highlight-x.md', 'short-island.md'].map((file) => ({ file })),
    videos: [{ of: 'highlight', name: 'Highlight', text: 'highlight-x.md', state: 'in' }],
  } as unknown as Kit;
  expect(kit.pieces.map((p) => videoOf(kit, p.file))).toEqual([
    'film',
    'highlight',
    'short-island.md',
  ]);
});
