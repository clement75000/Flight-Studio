import { expect, it } from 'vitest';
import { media } from '../shared/api';
import { wasTaken } from './DragPicture';

it('ticks a picture only when it was dropped somewhere', () => {
  expect(wasTaken('copy')).toBe(true);
  expect(wasTaken('move')).toBe(true);
  expect(wasTaken('none')).toBe(false);
});

it('has the name of the file last in its address: the browser names the dragged file by it', () => {
  const url = new URL(media('2026-12-25 a', 'publish/miniatures/thumb 1.jpg', 3), 'http://a');
  expect(decodeURIComponent(url.pathname.split('/').at(-1) ?? '')).toBe('thumb 1.jpg');
});
