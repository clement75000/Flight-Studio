import { describe, expect, it } from 'vitest';
import {
  captionRows,
  layoutShort,
  rowsOf,
  shortEnd,
  shortProblems,
  shortSeconds,
  shortSpec,
  shownOf,
  windowOf,
  withEnd,
  type Short,
  type ShortClip,
} from './shorts';

const clip = (x: Partial<ShortClip>): ShortClip => ({
  ...{ id: '', seg: 'a', in: 0, out: 2, layout: 'full', inside: false },
  ...{ title: '', sub: '', text: '', box: null },
  ...x,
});
const short = (...clips: ShortClip[]): Short => ({
  ...{ id: '1', name: 'A turn', caption: '', tags: [], why: '', music: true, branding: false },
  clips,
});
const takes = [{ seg: 'a', seconds: 100, camera: [23], app: false }];
const texts = (s: Short) =>
  shortProblems(s, takes)
    .map((p) => p.text)
    .join(' ');

describe('the window on the aircraft', () => {
  it('is a column when it fits with air around it, else a band, and never leaves the picture', () => {
    expect(windowOf({ left: 800, top: 300, right: 1200, bottom: 600 })).toEqual({
      ...{ kind: 'column', w: 608, x: 696 },
    });
    expect(windowOf({ left: 0, top: 300, right: 200, bottom: 600 }).x).toBe(0);
    const band = windowOf({ left: 400, top: 300, right: 1300, bottom: 600 });
    expect(band.kind).toBe('band');
    expect(band.x).toBeLessThan(400);
    expect(band.x + band.w).toBeGreaterThan(1300);
    expect(windowOf(null)).toEqual({ kind: 'band', w: 1920, x: 0 });
  });
});

describe('time', () => {
  it('shows the longest shot of a clip, and joins clips by a dissolve', () => {
    expect(shownOf(clip({ in: 20, out: 28 }), [23])).toEqual({ in: 23, out: 28 });
    const s = short(clip({}), clip({ in: 20, out: 28 }));
    expect(shortSeconds(s, takes)).toBeCloseTo(6.7);
    expect(layoutShort(s, takes)[1]!.parts[0]).toMatchObject({ in: 23, from: 1.7 });
  });
});

describe('the end screen', () => {
  const outro = { seg: 'a', in: 50, out: 60, title: 'Home' };
  const film = { intro: outro, clips: [], outro };
  const s = { ...short(clip({}), clip({ in: 20, out: 28 })), branding: true };
  it('shows the calm shot the film ends on, else the last one from outside', () => {
    expect(shortEnd(s, takes, film)).toEqual({ seg: 'a', in: 50, out: 54 });
    const screen = { shots: [{ seg: 'a', in: 70, out: 73 }] };
    expect(shortEnd(s, takes, { ...film, outro: { ...outro, screen } })?.in).toBe(70);
    // Never across a camera change, and never a page that is drawn already.
    expect(shortEnd(s, takes, null)).toEqual({ seg: 'a', in: 23, out: 27 });
    expect(shortEnd(s, takes, { ...film, outro: { ...outro, drawn: true } })?.in).toBe(23);
    const cockpit = clip({ in: 40, out: 45, inside: true });
    expect(shortEnd({ ...s, clips: [...s.clips, cockpit] }, takes, null)?.in).toBe(23);
  });
  it('is one more shot, only when it is wanted', () => {
    const whole = withEnd(s, shortEnd(s, takes, film));
    expect(shortSeconds(whole, takes)).toBeCloseTo(6.7 + 3.7);
    expect(shortSpec(whole).clips.at(-1)).toEqual({
      ...{ seg: 'a', in: 50, out: 54, layout: 'full', subject: [0, 0, 1920, 1080] },
    });
    expect(shortEnd({ ...s, branding: false }, takes, film)).toBeNull();
    expect(withEnd(s, null)).toBe(s);
  });
});

describe('what is wrong with it', () => {
  it('nothing, when it opens fast and goes inside once', () => {
    const inside = clip({ in: 40, out: 45, inside: true });
    expect(shortProblems(short(clip({ title: 'Which way?' }), inside), takes)).toEqual([]);
  });
  it('stops what the script would refuse', () => {
    const inside = clip({ in: 40, out: 45, inside: true });
    expect(texts(short(inside, clip({}), inside))).toContain('more than once');
    expect(texts(short(clip({ seg: 'b' }), clip({})))).toContain('not in this flight');
    expect(texts(short(clip({}), clip({ in: 98, out: 104 })))).toContain('past the end');
    expect(texts(short(clip({}), clip({ layout: 'split' })))).toContain('was not filmed');
    expect(texts(short(clip({}), clip({ in: 5, out: 5.5 })))).toContain('shorter than a second');
    expect(texts(short(clip({})))).toContain('two shots');
    const long = clip({ in: 24, out: 99 });
    expect(texts(short(clip({}), long, long, long))).toContain('3 minutes');
  });
  it('only tells what makes it weaker', () => {
    const s = short(clip({ out: 5, title: 'A title that never fits' }), clip({ in: 20, out: 90 }));
    const list = shortProblems(s, takes);
    expect(list.every((p) => !p.stops)).toBe(true);
    expect(list.map((p) => p.text).join(' ')).toMatch(/too long.*longest shot.*2\.5.*a minute/);
  });
});

it('is written as the script reads it', () => {
  const box = { left: 1, top: 2, right: 3, bottom: 4 };
  const caption = 'The taxiway joins too far along, so it has to turn';
  const spec = shortSpec(
    short(
      clip({ title: 'Which way?', sub: 'Skiathos', box }),
      clip({ layout: 'split', title: 'Not shown', sub: 'Pushback', text: caption }),
    ),
  );
  expect(spec.clips).toEqual([
    {
      ...{ seg: 'a', in: 0, out: 2, layout: 'full', subject: [1, 2, 3, 4] },
      ...{ title: 'Which way?', sub: 'Skiathos' },
    },
    {
      ...{ seg: 'a', in: 0, out: 2, layout: 'split', subject: [0, 0, 1920, 1080] },
      ...{ label: 'Pushback', text: 'The taxiway joins too far\nalong, so it has to turn' },
    },
  ]);
  expect(rowsOf('', 10)).toEqual([]);
});

it('has a caption with a small line on a full shot without a title', () => {
  const s = short(clip({ sub: 'Madeira to Tenerife', text: 'One runway, somewhere ahead' }));
  const spec = shortSpec(s, '0xFFC21A');
  expect(spec.accent).toBe('0xFFC21A');
  expect(spec.clips[0]).toMatchObject({
    ...{ label: 'Madeira to Tenerife', text: 'One runway,\nsomewhere ahead' },
  });
  expect(spec.clips[0]).not.toHaveProperty('sub');
  // No word is left alone on the last row.
  expect(captionRows('About 70 seconds left', 'full')).toEqual(['About 70', 'seconds left']);
  expect(captionRows('', 'full')).toEqual([]);
  // A long one from before keeps all its words, in no more rows than there is room for.
  const long = 'Welcome to Agadir: full daylight after 71 minutes in the air';
  expect(captionRows(long, 'full')).toHaveLength(3);
  expect(captionRows(long, 'full').join(' ')).toBe(long);
  expect(texts(short(clip({ text: long }), clip({})))).toContain('caption is too long');
});
