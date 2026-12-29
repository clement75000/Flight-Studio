import { expect, it } from 'vitest';
import {
  nextStep,
  postedOf,
  progressOf,
  STEPS,
  type Branch,
  type FlightProgress,
  type ProgressOf,
} from './progress';

const short = (id: string) => ({ id, name: `Idea ${id}` });
const video = (current = true) => ({ file: 'shorts/x.mp4', current });
const empty = { pieces: [], videos: [], posted: {}, stale: false };
const piece = (file: string, own: string | null = 'videos/x.mp4') => ({
  file,
  title: file,
  video: own,
});
const of = (x: {
  cut?: boolean;
  film?: boolean;
  kit?: object;
  highlight?: object | null;
  shorts?: readonly { id: string; file: string | null; current: boolean }[];
}) =>
  progressOf({
    v: {
      cut: x.cut === false ? null : {},
      films: x.film === undefined ? [] : [{ current: x.film }],
    },
    kit: { ...empty, ...x.kit },
    highlight: x.highlight ? { highlight: {}, ...x.highlight } : { highlight: null },
    shorts: { shorts: { list: (x.shorts ?? []).map((s) => short(s.id)) }, views: x.shorts ?? [] },
  } as unknown as ProgressOf);
const steps = (b: Branch | undefined) => STEPS.map((s) => b?.steps[s]).join(' ');
const says = (p: FlightProgress) => p.branches.map((b) => nextStep(b, p)?.text ?? 'Posted');

it('follows the film from its cut to the kit', () => {
  const film = (x: Parameters<typeof of>[0]) => {
    const p = of(x);
    return [steps(p.branches[0]), says(p)[0]];
  };
  const kit = { pieces: [piece('youtube-x.md')] };
  expect(film({ cut: false })).toEqual(['todo todo todo todo', 'Make a first cut']);
  expect(film({})).toEqual(['done todo todo todo', 'Render the film']);
  expect(film({ film: false })).toEqual(['done old todo todo', 'Render it again']);
  expect(film({ film: true })).toEqual(['done done todo todo', 'Make the publish kit']);
  expect(film({ film: true, kit: { ...kit, stale: true } })).toEqual([
    'done done old todo',
    'Make the kit again',
  ]);
  expect(film({ film: true, kit })).toEqual(['done done done todo', 'Post it']);
  // A finished film that was opened without its cut.
  expect(film({ cut: false, film: false })[0]).toBe('done done todo todo');
});

it('follows the highlight and each Short on their own', () => {
  const p = of({
    film: true,
    highlight: video(),
    shorts: [
      { id: '1', ...video() },
      { id: '2', ...video(false) },
      { id: '3', file: null, current: false },
      { id: '4', ...video() },
    ],
    kit: {
      pieces: [piece('youtube-x.md'), piece('highlight-x.md'), piece('short-4-x.md')],
      videos: [
        { of: 'highlight', text: 'highlight-x.md', state: 'in' },
        { of: '1', text: null, state: 'missing' },
        { of: '4', text: 'short-4-x.md', state: 'changed' },
      ],
    },
  });
  expect(p.branches.map((b) => b.name)).toEqual([
    ...['Film', 'Highlight', 'Short 1', 'Short 2', 'Short 3', 'Short 4'],
  ]);
  expect(says(p)).toEqual([
    'Post it',
    'Post it',
    'Add it to the kit',
    'Make the video again',
    'Make the video',
    'Add the new video to the kit',
  ]);
  expect(nextStep(p.branches[1]!, p)?.page).toBe('/publish?post=highlight-x.md');
  expect(p.without).toEqual([]);
  // The idea nobody made a video of is not waited for.
  expect(postedOf(p)).toEqual({ posted: 0, of: 5 });
});

it('needs the film before a kit for the others', () => {
  const p = of({ highlight: video() });
  expect(says(p)).toEqual(['Render the film', 'Render the film first']);
  expect(p.without).toEqual(['shorts']);
});

it('leaves nothing to do for a video that is posted, whatever changed since', () => {
  const p = of({
    film: false,
    kit: { pieces: [piece('youtube-x.md')], stale: true, posted: { film: { at: 1, link: '' } } },
  });
  expect(says(p)).toEqual(['Posted']);
  expect(postedOf(p)).toEqual({ posted: 1, of: 1 });
  expect(p.without).toEqual(['highlight', 'shorts']);
});

it('has a branch for each video of a kit made elsewhere', () => {
  const p = of({
    film: true,
    kit: {
      pieces: [
        piece('youtube-x.md'),
        piece('highlight-x.md'),
        piece('short-island.md'),
        piece('reddit.md', null),
      ],
      posted: { 'short-island.md': { at: 1, link: '' } },
    },
  });
  expect(p.branches.map((b) => b.of)).toEqual(['film', 'highlight-x.md', 'short-island.md']);
  expect(p.branches.map((b) => b.name)).toEqual(['Film', 'Highlight', 'Short']);
  expect(says(p)).toEqual(['Post it', 'Post it', 'Posted']);
  expect(p.without).toEqual([]);
});
