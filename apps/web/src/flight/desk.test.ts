import { expect, it } from 'vitest';
import { textsName } from './desk';

it('names the tab of the texts by what is on it, while that is short', () => {
  expect(textsName(['Description', 'Tags'])).toBe('Description and tags');
  expect(textsName(['Description', 'Tags (under 500 characters)'])).toBe('Description and tags');
  expect(textsName(['Description'])).toBe('Description');
  expect(textsName(['Description', 'Pinned comment', 'Tags'])).toBe('Texts');
  expect(textsName(['TikTok caption with everything', 'Instagram Reels caption'])).toBe('Texts');
});
