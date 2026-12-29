import { describe, expect, it } from 'vitest';
import { answerSchema, changesIn, pageOfChanges, proposalSchema } from './proposal';
import {
  applyShortChanges,
  changesShorts,
  describeShortChange,
  reviewShortChanges,
  shortOpSchema,
  shortsSeenAt,
  toFrame,
  type ShortChange,
} from './short-changes';
import { MOST_SHORT_SHOTS, shortsSchema, withShotIds, type Short } from './shorts';

const shot = {
  seg: 'a',
  in: 10,
  out: 12,
  layout: 'full',
  inside: false,
  title: '',
  sub: '',
  text: '',
};
const box = { left: 700, top: 400, right: 1100, bottom: 640 };
const about = { name: 'So low?', caption: 'One runway.', tags: ['msfs'], why: '', music: true };
const { list } = shortsSchema.parse({
  list: ['1', '2'].map((id) => ({
    ...{ id, ...about },
    clips: [shot, { ...shot, in: 20, out: 22 }, { ...shot, in: 30, out: 32 }].map((c) => ({
      ...{ ...c, box },
    })),
  })),
});
const now = list.map(withShotIds);
const takes = [{ seg: 'a', seconds: 100, camera: [], app: false }];
const op = (o: object): ShortChange => ({
  op: shortOpSchema.parse({ short: '1', why: 'w', ...o }),
});
const ids = (s: Short | undefined) => s?.clips.map((c) => c.id);

it('gives shots names that stay, also in files from before they had any', () => {
  expect(ids(now[0])).toEqual(['s1', 's2', 's3']);
  const left = { ...now[0]!, clips: now[0]!.clips.slice(1) };
  expect(ids(withShotIds(left))).toEqual(['s2', 's3']);
  const twice = { ...left, clips: [left.clips[0]!, left.clips[0]!, { ...left.clips[1]!, id: '' }] };
  expect(new Set(ids(withShotIds(twice))).size).toBe(3);
});

describe('changes to the Shorts', () => {
  it('change one Short, and leave the frame and the others as they are', () => {
    const [one, two] = applyShortChanges(now, [
      op({ op: 'change', shot: 's1', set: { title: 'One try' } }),
      op({ op: 'move', shot: 's3', after: null }),
      op({ op: 'about', set: { music: false } }),
    ]);
    expect(ids(one)).toEqual(['s3', 's1', 's2']);
    expect(one).toMatchObject({ music: false, name: 'So low?' });
    expect(one!.clips[1]).toMatchObject({ title: 'One try', in: 10, box });
    expect(two).toEqual(now[1]);
  });
  it('add shots in the order given, and never more than a file may hold', () => {
    const add = (from: number) => op({ op: 'add', after: 's1', set: { ...shot, in: from } });
    const [one] = applyShortChanges(now, [add(1), { ...add(2), box }]);
    expect(one!.clips.map((c) => c.in)).toEqual([10, 1, 2, 20, 30]);
    expect(one!.clips.map((c) => c.box)).toEqual([box, null, box, box, box]);
    const many = applyShortChanges(
      now,
      Array.from({ length: 30 }, () => add(1)),
    );
    expect(many[0]!.clips).toHaveLength(MOST_SHORT_SHOTS);
    expect(shortsSchema.safeParse({ list: many }).success).toBe(true);
  });
  it('do nothing to what is gone', () => {
    const gone = [
      op({ op: 'remove', shot: 's9' }),
      op({ op: 'change', shot: 's9', set: { title: 'x' } }),
      op({ op: 'move', shot: 's1', after: 's1' }),
      op({ op: 'about', short: '9', set: { name: 'x' } }),
      op({ op: 'about', set: { name: 'So low?' } }),
    ];
    expect(gone.map((c) => changesShorts(now, c))).toEqual(gone.map(() => false));
    // A shot after one that is gone comes last, never silently first.
    const [one] = applyShortChanges(now, [op({ op: 'move', shot: 's1', after: 's9' })]);
    expect(ids(one)).toEqual(['s2', 's3', 's1']);
  });
  it('are seen where they are made, and what is taken out as it was', () => {
    const seen = shortsSeenAt(now, [
      op({ op: 'add', after: null, set: shot }),
      op({ op: 'remove', shot: 's2' }),
      op({ op: 'change', shot: 's2', set: { title: 'x' } }),
      op({ op: 'about', set: { caption: '' } }),
    ]);
    expect(seen.map((x) => [x.side, x.shot])).toEqual([
      ['after', 's4'],
      ['before', 's2'],
      ['before', 's2'],
      ['after', null],
    ]);
  });
  it('need the aircraft found again only in other footage', () => {
    const set = (x: object) => toFrame(now, op({ op: 'change', shot: 's1', set: x }));
    expect(set({ title: 'x' })).toBeNull();
    expect(set({ in: 10.5 })).toBeNull();
    expect(set({ out: 14 })).toMatchObject({ in: 10, out: 14, box: null });
    expect(set({ seg: 'b' })).toMatchObject({ seg: 'b' });
    expect(set({ layout: 'split' })).toBeNull();
    expect(toFrame(now, op({ op: 'add', after: null, set: shot }))).toMatchObject(shot);
    expect(toFrame(now, op({ op: 'remove', shot: 's1' }))).toBeNull();
    expect(toFrame(now, op({ op: 'remove', short: '9', shot: 's1' }))).toBeNull();
  });
  it('say what they would bring, but not what was wrong before', () => {
    const long = now.map((s) => ({
      ...s,
      clips: s.clips.map((c) => (c.id === 's3' ? { ...c, title: 'A title that never fits' } : c)),
    }));
    const brings = reviewShortChanges(
      long,
      [
        op({ op: 'move', shot: 's3', after: null }),
        op({ op: 'change', shot: 's2', set: { out: 200 } }),
        op({ op: 'change', shot: 's1', set: { text: 'Good' } }),
        op({ op: 'remove', short: '9', shot: 's1' }),
      ],
      takes,
      null,
    );
    expect(brings.map((b) => b.map((p) => p.stops))).toEqual([[], [true, true], [], []]);
  });
  it('read as plain words', () => {
    const says = (o: object) => describeShortChange(now, op(o));
    expect(says({ op: 'remove', shot: 's2' })).toBe('Remove shot 2');
    expect(says({ op: 'move', shot: 's3', after: 's1' })).toBe('Move shot 3 after shot 1');
    expect(says({ op: 'add', after: null, set: { ...shot, text: 'Hi' } })).toBe(
      'Add 0:10 to 0:12 “Hi” to the start',
    );
    expect(says({ op: 'change', shot: 's1', set: { out: 11.5, title: 'x', sub: '' } })).toBe(
      'Shot 1: shorten by 0.5 s, title “x”, no second line',
    );
    expect(says({ op: 'change', shot: 's1', set: { in: 11, out: 13 } })).toBe(
      'Shot 1: move its edges',
    );
    expect(says({ op: 'change', shot: 's1', set: { seg: 'b', in: 1, layout: 'split' } })).toBe(
      'Shot 1: other footage, show the app below the game',
    );
    expect(says({ op: 'about', set: { name: 'Low', tags: [], branding: false } })).toBe(
      'The whole Short: name it “Low”, no tags, without an end screen',
    );
    expect(says({ op: 'remove', shot: 's9' })).toBe('Remove a shot that is gone');
  });
});

it('is counted with the other changes, and leads to its page', () => {
  const change = { op: 'remove', clip: 'c1', why: '' };
  const short = op({ op: 'remove', shot: 's1' });
  const of = (o: object) => proposalSchema.parse({ say: '', ops: [], ...o });
  expect(changesIn(of({ ops: [change], highlight: [change], shorts: [short] }))).toBe(3);
  expect(pageOfChanges(of({ ops: [change], shorts: [short] }))).toBe('/cut');
  expect(pageOfChanges(of({ highlight: [change], shorts: [short] }))).toBe('/shorts');
  expect(pageOfChanges(of({ highlight: [change] }))).toBe('/shorts?part=highlight');
  // Claude names no place for the aircraft: that is read from pictures.
  const said = answerSchema.parse({
    ...{ say: '', ops: [] },
    shorts: [{ op: 'change', short: '1', shot: 's1', why: '', set: { title: 'x', box } }],
  });
  expect(said.shorts[0]).toMatchObject({ set: { title: 'x' } });
  expect(JSON.stringify(said)).not.toContain('box');
});
