import { describe, expect, it } from 'vitest';
import {
  applyOps,
  changesFilm,
  checkCut,
  commit,
  describeOp,
  decided,
  detectPhases,
  edlSchema,
  history,
  insertAfter,
  letGo,
  landingSteps,
  momentsOf,
  moveBy,
  opSchema,
  patchClip,
  followPhase,
  startPhases,
  phasesInTake,
  profileOf,
  proposalSchema,
  headlineOf,
  isUpright,
  readCopy,
  fillIn,
  reviewOps,
  seenAt,
  redo,
  removeClip,
  split,
  tagCount,
  trim,
  undo,
  withIds,
  type Cut,
  type Op,
  type TakeEvidence,
} from './index';
import { sampleFlight } from './testing';

const samples = sampleFlight();
const evidence = (more: Partial<TakeEvidence> = {}): TakeEvidence => ({
  mark: { step: 'a', startMs: 1_000_500, gameStartMs: 1_002_000 },
  duration: 1498,
  samples,
  shots: [],
  inputs: [],
  pilotMarks: [],
  freezes: [],
  speech: [],
  ...more,
});
const cut = (): Cut =>
  withIds(
    edlSchema.parse({
      logo: false,
      beds: { wind: { seg: 'a' } },
      intro: { seg: 'a', in: 0, out: 10, title: 'A – B' },
      outro: { seg: 'a', in: 90, out: 100, title: 'Down' },
      clips: [
        { seg: 'a', in: 10, out: 30, phase: 'Taxi', speed: 4 },
        {
          seg: 'a',
          in: 30,
          out: 50,
          phase: 'Takeoff',
          title: 'Off',
          notes: [
            { at: 32, text: 'x' },
            { at: 45, text: 'y' },
          ],
        },
        { seg: 'a', in: 60, out: 70 },
      ],
    }),
  );

describe('phases', () => {
  it('names the whole flight in order', () => {
    expect(detectPhases(samples).map((p) => p.phase)).toEqual([
      'Gate',
      'Taxi',
      'Takeoff',
      'Climb',
      'Cruise',
      'Descent',
      'Approach',
      'Landing',
      'Taxi in',
      'Parked',
    ]);
  });
  it('copes with nothing, and with a flight that never left the ground', () => {
    expect(detectPhases([])).toEqual([]);
    expect(detectPhases(samples.slice(0, 150)).map((p) => p.phase)).toEqual(['Gate', 'Taxi']);
  });
  it('says what is happening now', () => {
    const s = samples[0]!;
    const now = (p: Partial<typeof s>, flown = false) =>
      followPhase(startPhases(flown), { ...s, ...p }).phase;
    expect(now({})).toBe('Gate');
    expect(now({}, true)).toBe('Parked');
    expect(now({ gs: 10 })).toBe('Taxi');
    expect(now({ gs: 10 }, true)).toBe('Taxi in');
    expect(now({ gs: 90 })).toBe('Takeoff');
    expect(now({ gs: 90 }, true)).toBe('Landing');
    expect(now({ onGround: false, vs: 1500, agl: 500 }, true)).toBe('Takeoff');
    expect(now({ onGround: false, vs: 1500, agl: 5000 }, true)).toBe('Climb');
    expect(now({ onGround: false, vs: -900, agl: 5000 }, true)).toBe('Descent');
    expect(now({ onGround: false, vs: -900, agl: 900 }, true)).toBe('Approach');
    expect(now({ onGround: false, vs: 0, agl: 900 }, true)).toBe('Approach');
    expect(now({ onGround: false, vs: 0, agl: 9000 }, true)).toBe('Cruise');
  });
  it('calls only the climb from the runway a takeoff', () => {
    const s = samples[0]!;
    let at = 0;
    let m = startPhases();
    /** Flies on for some seconds, from one height to another, and says the phases in turn. */
    const fly = (seconds: number, from: number, to: number, onGround = false, gs = 200) => {
      const seen: string[] = [];
      for (let i = 0; i < seconds; i++) {
        at += 1000;
        const alt = from + ((to - from) * i) / seconds;
        const vs = ((to - from) / seconds) * 60;
        m = followPhase(m, { ...s, at, alt, agl: alt, vs, gs, onGround });
        if (seen.at(-1) !== m.phase) seen.push(m.phase ?? '');
      }
      return seen;
    };
    expect(fly(20, 0, 0, true, 90)).toEqual(['Takeoff']);
    expect(fly(3, 0, 5)).toEqual(['Takeoff']); // the wheels leave before it climbs
    expect(fly(100, 5, 2500)).toEqual(['Takeoff', 'Climb']);
    expect(fly(20, 2500, 2500)).toEqual(['Climb']); // levels off for a moment
    expect(fly(200, 2500, 9000)).toEqual(['Climb']);
    expect(fly(100, 9000, 9000)).toEqual(['Cruise']);
    expect(fly(300, 9000, 1000)).toEqual(['Descent', 'Approach']);
    // As flown on 27 December 2026: low and level, with small steps up. It read Takeoff, Approach, Takeoff…
    expect(fly(90, 1000, 1000)).toEqual(['Approach']);
    expect(fly(20, 1000, 1300)).toEqual(['Approach']);
    expect(fly(90, 1300, 1300)).toEqual(['Approach']);
    // Given up: a climb, but no takeoff.
    expect(fly(60, 1300, 2800)).toEqual(['Approach', 'Climb']);
    expect(fly(120, 2800, 0)).toEqual(['Approach']);
    expect(fly(5, 0, 0, true, 100)).toEqual(['Landing']);
    // Touch and go
    expect(fly(60, 10, 1400)).toEqual(['Takeoff']);
  });
});

describe('moments', () => {
  it('finds the turning points, with the landing rate just before the wheels', () => {
    const m = momentsOf(evidence());
    expect(m.map((x) => x.title)).toEqual(
      expect.arrayContaining([
        'Rotation',
        'Gear up',
        'Autopilot on',
        'Steep turn',
        'Top of climb',
        'Start of descent',
        'Touchdown',
        'Engines off',
      ]),
    );
    expect(m.find((x) => x.title === 'Touchdown')?.detail).toMatch(/^180 ft\/min/);
    // Sample time 250 s, video starts 2 s after the first sample, 25 s of lead.
    expect(m.find((x) => x.title === 'Rotation')?.t0).toBe(223);
  });
  it('adds shots, marks, failures, freezes and speech on the video clock', () => {
    const m = momentsOf(
      evidence({
        samples: [],
        pilotMarks: [1_042_000],
        freezes: [
          { at: 5, ms: 900 },
          { at: 6, ms: 200 },
        ],
        speech: [{ from: 70, to: 73, text: 'Cabin crew' }],
        shots: [
          { t0: 20, t1: 30, keep: 'must', what: 'Orbit' },
          { t0: 40, t1: 42, keep: 'follow', what: 'x' },
          { t0: 50, t1: 55, keep: 'pick', what: 'Drone', ended: 'stopped' },
        ],
        inputs: [
          { t: 100, kind: 'milestone', airborne: true, ias: 140, alt: 500 },
          { t: 110, kind: 'milestone', ap1: true },
          { t: 111, kind: 'milestone', ap1: false },
          { t: 112, kind: 'milestone', airborne: false },
          { t: 113, kind: 'milestone', engines: 0 },
          { t: 114, kind: 'milestone', engines: 2 },
          { t: 115, kind: 'milestone', brake: true, ias: 0 },
          { t: 116, kind: 'milestone', brake: false },
          { t: 120, kind: 'command', type: 'fcu.x', status: 'failed' },
          { t: 1600, kind: 'http-error' },
        ],
      }),
    );
    expect(m.find((x) => x.title === 'Orbit')).toMatchObject({
      t0: 18.5,
      t1: 28.5,
      must: true,
      takeId: 'a@20',
    });
    expect(m.find((x) => x.kind === 'mark')).toMatchObject({ t0: 30, t1: 46 });
    expect(m.filter((x) => x.title === 'The picture froze')).toHaveLength(1);
    expect(m.filter((x) => x.title === 'The app reported a failure')).toHaveLength(1);
    expect(m.map((x) => x.title)).toEqual(
      expect.arrayContaining(['2 engines running', 'Cabin crew', 'Drone', 'Rotation', 'Touchdown']),
    );
    expect(m.some((x) => x.title === 'x')).toBe(false);
  });
  it('draws the altitude, from telemetry or from the log', () => {
    expect(profileOf(evidence(), 100).length).toBeLessThanOrEqual(101);
    expect(
      profileOf(
        evidence({
          samples: [],
          inputs: [{ t: 9, kind: 'milestone', alt: 80 }],
          shots: [{ t0: 3, t1: 4, what: 'x', alt: 50 }],
        }),
      ),
    ).toEqual([
      { seg: 'a', t: 1.5, alt: 50 },
      { seg: 'a', t: 7.5, alt: 80 },
    ]);
    expect(phasesInTake(evidence())[0]).toMatchObject({ phase: 'Gate', t0: 0 });
  });
});

describe('the cut', () => {
  it('keeps keys it does not know, and gives unique ids', () => {
    const c = withIds(
      edlSchema.parse({
        ...cut(),
        clips: [
          { id: 'c1', seg: 'a', in: 0, out: 2 },
          { id: 'c1', seg: 'a', in: 0, out: 2 },
        ],
      }),
    );
    expect(new Set(c.clips.map((x) => x.id)).size).toBe(2);
    expect(c['beds']).toEqual({ wind: { seg: 'a' } });
  });
  it('trims without crossing or leaving the take', () => {
    expect(trim(cut(), 'c2', 'in', 60).clips[1]?.in).toBe(49);
    expect(trim(cut(), 'c2', 'in', -5).clips[1]?.in).toBe(0);
    expect(trim(cut(), 'c2', 'out', 500, 100).clips[1]?.out).toBe(100);
  });
  it('splits: the title stays first, notes go where they fall', () => {
    const c = split(cut(), 'c2', 40);
    expect(c.clips.map((x) => [x.id, x.in, x.out, x.title])).toEqual([
      ['c1', 10, 30, undefined],
      ['c2', 30, 40, 'Off'],
      ['c4', 40, 50, undefined],
      ['c3', 60, 70, undefined],
    ]);
    expect(c.clips[2]?.notes).toHaveLength(1);
    expect(split(cut(), 'c2', 30.2)).toEqual(cut());
    expect(split(cut(), 'c3', 65).clips).toHaveLength(4);
  });
  it('moves, removes, inserts and patches', () => {
    expect(moveBy(cut(), 'c3', -1).clips.map((c) => c.id)).toEqual(['c1', 'c3', 'c2']);
    expect(moveBy(cut(), 'c1', -1)).toEqual(cut());
    expect(removeClip(cut(), 'c1').clips).toHaveLength(2);
    expect(insertAfter(cut(), { id: 'n', seg: 'a', in: 0, out: 2 }, null).clips[0]?.id).toBe('n');
    expect(insertAfter(cut(), { id: 'n', seg: 'a', in: 0, out: 2 }, 'gone').clips.at(-1)?.id).toBe(
      'n',
    );
    expect('title' in patchClip(cut(), 'c2', { title: undefined }).clips[1]!).toBe(false);
  });
  it('checks the engine’s rules', () => {
    expect(checkCut(cut(), { a: 100 }, [])).toEqual([]);
    const bad = { ...cut(), clips: [{ id: 'z', seg: 'b', in: 1, out: 1.2, speed: 3 }] };
    expect(
      checkCut(bad, { a: 95 }, [])
        .map((p) => p.text)
        .join(),
    ).toMatch(/past the end.*no take called b.*shorter than a second.*Only taxi/);
    expect(checkCut({ ...cut(), clips: [] }, { a: 100 }, [])).toHaveLength(1);
  });
  it('protects shots the pilot set up', () => {
    const best = [
      { id: 'a@44', seg: 'a', t0: 44, t1: 56, title: 'Orbit' },
      { id: 'a@12', seg: 'a', t0: 12, t1: 20, title: 'Nose' },
    ];
    expect(checkCut(cut(), { a: 100 }, best).map((p) => [p.clip, p.take])).toEqual([
      ['c2', 'a@44'],
      ['c1', 'a@12'],
    ]);
    expect(checkCut(letGo(letGo(cut(), 'a@44'), 'a@12'), { a: 100 }, best)).toEqual([]);
  });
});

describe('proposals', () => {
  const ops: Op[] = [
    {
      op: 'change',
      clip: 'c1',
      set: { out: 20, pip: 'on', speed: 2, title: 'T', sub: 's', phase: 'Taxi' },
      why: 'w',
    },
    { op: 'remove', clip: 'c3', why: 'w' },
    { op: 'move', clip: 'c1', after: 'c2', why: 'w' },
    { op: 'add', after: null, set: { seg: 'a', in: 70, out: 75, title: 'New' }, why: 'w' },
  ];
  it('keeps clips added at one place in the order given, also after the opening', () => {
    const add = (from: number, after: string | null): Op => ({
      op: 'add',
      after,
      set: { seg: 'a', in: from, out: from + 5 },
      why: '',
    });
    const at = (ops: Op[]) => applyOps(cut(), ops).clips.map((c) => c.in);
    const [first, second, third] = cut().clips.map((c) => c.in);
    expect(at([add(300, 'c1'), add(400, 'c1')])).toEqual([first, 300, 400, second, third]);
    expect(at([add(300, 'intro'), add(400, null)])).toEqual([300, 400, first, second, third]);
  });
  it('splits exactly a second in, whatever the arithmetic says', () => {
    const c = patchClip(cut(), 'c1', { in: 2.64, out: 5.4, speed: 1 });
    expect(split(c, 'c1', 2.64 + 0.9999999).clips).toHaveLength(cut().clips.length + 1);
  });
  it('counts a second on the screen, not in the footage', () => {
    const fast = patchClip(cut(), 'c1', { phase: 'Taxi', speed: 6, in: 0, out: 4 });
    expect(
      checkCut(fast, { a: 100, b: 100 }, [])
        .map((p) => p.text)
        .join(),
    ).toContain('shorter than a second');
    expect(trim(fast, 'c1', 'out', 1).clips[0]?.out).toBe(6);
  });
  it('changes the opening and the ending, which always keep a title', () => {
    const before = cut();
    const op: Op = { op: 'change', clip: 'intro', set: { in: 2, out: 9, title: '' }, why: 'w' };
    const after = applyOps(before, [op, { ...op, clip: 'outro', set: { title: 'Home' } }]);
    expect(after.intro).toEqual({ ...before.intro, in: 2, out: 9 });
    expect(after.outro).toEqual({ ...before.outro, title: 'Home' });
    expect(describeOp(before, op)).toMatch(/^the opening: /);
  });
  it('applies the chosen steps, and ignores what is gone', () => {
    expect(applyOps(cut(), ops).clips.map((c) => c.id)).toEqual(['c3', 'c2', 'c1']);
    expect(applyOps(cut(), ops.slice(1, 2)).clips).toHaveLength(2);
    expect(
      applyOps(cut(), [
        { op: 'change', clip: 'q', set: {}, why: '' },
        { op: 'move', clip: 'q', after: null, why: '' },
      ]),
    ).toEqual(cut());
  });
  it('says each step in plain words', () => {
    expect(ops.map((o) => describeOp(cut(), o))).toEqual([
      '“Taxi”: shorten by 5 s, play at ×2, title “T”, new caption, phase Taxi, show the app',
      'Remove “clip 3”',
      'Move “Taxi” after “Off”',
      'Add 1:10 to 1:15 “New” after the opening',
    ]);
    expect(
      describeOp(cut(), { op: 'change', clip: 'c2', set: { in: 31, out: 51, title: '' }, why: '' }),
    ).toBe('“Off”: move its edges, no title');
    expect(
      describeOp(
        cut(),
        { op: 'remove', clip: cut().clips.find((c) => !c.title)?.id ?? '', why: '' },
        () => 'Side arc',
      ),
    ).toBe('Remove “Side arc”');
    expect(describeOp(cut(), { op: 'remove', clip: 'q', why: '' })).toBe(
      'Remove a clip that is gone',
    );
    expect(describeOp(cut(), { op: 'change', clip: 'c2', set: {}, why: '' })).toBe(
      '“Off”: no change',
    );
  });
  it('drops keys Claude may not set', () => {
    const op = opSchema.parse({
      op: 'change',
      clip: 'c1',
      set: { out: 2, still: { file: '../x' }, seg: 'b' },
      why: '',
    });
    expect(op).toEqual({ op: 'change', clip: 'c1', set: { out: 2 }, why: '' });
    expect(proposalSchema.safeParse({ say: '', ops: [{ op: 'explode' }] }).success).toBe(false);
  });
  it('undoes and redoes', () => {
    let h = commit(commit(history(1), 2), 3);
    expect(commit(h, 3)).toBe(h);
    h = undo(undo(h));
    expect([h.now, undo(h).now, redo(h).now, redo(redo(redo(h))).now]).toEqual([1, 1, 2, 3]);
    expect(commit(h, 9).future).toEqual([]);
  });
});

describe('the publish kit', () => {
  it('keeps brackets that belong to a title', () => {
    const t = readCopy('a.md', '## Titles\n\n1. Madeira (LPMA) in a gale (41 chars)\n');
    expect(t.parts[0]?.text).toBe('Madeira (LPMA) in a gale');
  });
  it('reads titles, description, tags and files', () => {
    const p = readCopy(
      'youtube-x.md',
      '# My film\n\nVideo `videos/x.mp4`, `miniatures/x-thumb-1.jpg`\n\n## Titles\n1. **First** (pick)\n2. Second\n\n## Description\n---\nHello\n[LIVERY CREDITS]\n---\n\n## Tags\n```\na b, c\n```\n## Reddit\n> one\n> two\n',
    );
    expect(p).toMatchObject({
      title: 'My film',
      video: 'videos/x.mp4',
      pictures: ['miniatures/x-thumb-1.jpg'],
      holes: ['[LIVERY CREDITS]'],
    });
    expect(p.parts.map((x) => [x.label, x.text, x.count, x.limit])).toEqual([
      ['Titles', 'First', 5, 100],
      ['Titles 2', 'Second', 6, 100],
      ['Description', 'Hello\n[LIVERY CREDITS]', 22, 5000],
      ['Tags', 'a b, c', 7, 500],
      ['Reddit', 'one\ntwo', 7, 40000],
    ]);
    expect(tagCount('')).toBe(0);
    expect(fillIn('By [A B] and [C D]', { '[A B]': ' $& ', '[C D]': ' ' })).toBe('By $& and [C D]');
    expect(readCopy('odd.md', '```\nopen').parts[0]?.text).toBe('open');
  });
  it('keeps what is said beside the texts, and the thumbnail Claude would use', () => {
    const p = readCopy(
      'youtube-x.md',
      '# My film\n\n- **Video**: `videos/x.mp4`\n- Thumbnail: `miniatures/b.jpg`, then `miniatures/a.jpg`\n- Made for kids: no\n\n## Titles\n1. One\n\n## Licences\nThe music is original.\n\n## Tags\n```\na\n```\n',
    );
    expect(p.pick).toBe('miniatures/b.jpg');
    expect(p.notes).toBe(
      '- Thumbnail: `miniatures/b.jpg`, then `miniatures/a.jpg`\n- Made for kids: no\n\n## Licences\nThe music is original.',
    );
    expect(readCopy('y.md', '# Y\n\n`miniatures/a.jpg`\n')).toMatchObject({ pick: null });
    expect(readCopy('z.md', '# Z\n\n## Tags\n```\na\n```\n').notes).toBe('');
  });
  it.each([
    ['a plain line', '## Tags\n\nred kite, a320, sea cliffs\n'],
    ['a heading with a remark', '## Tags (under 500 characters)\nred kite, a320, sea cliffs\n'],
    ['a line that names them', 'Tags: red kite, a320, sea cliffs\n'],
    ['a bold name in a list', '- **Tags:** red kite, a320, sea cliffs\n- Cover: the first\n'],
    [
      'a name above a block',
      '## YouTube Shorts\n- Tags (24 characters, with quotes; the limit is 500):\n  ```\n  red kite, a320, sea cliffs\n  ```\n',
    ],
    ['a name above a line', 'Tags:\n\nred kite, a320, sea cliffs\n'],
    [
      'a sentence above a block',
      '## Tags\n\nPaste this, as it is, into the tags field:\n\n```\nred kite, a320, sea cliffs\n```\n\nNot tested, so left out: "b747", on purpose.\n',
    ],
    ['one on each line', '## Tags\n\n- red kite\n- a320\n- sea cliffs\n'],
    ['a line that goes on', '## Tags\n\nred kite, a320, sea\ncliffs\n'],
    ['one after a comma', 'Tags: red kite, a320,\n  sea cliffs\n'],
    ['code marks', '## Tags\n\n`red kite, a320, sea cliffs`\n'],
    ['hashtags below', '## Tags\n\nred kite, a320, sea cliffs\n\nHashtags: #Kite #A320\n'],
    ['hashtags right below', '## Tags\nred kite, a320, sea cliffs\n#Kite #A320\n'],
    [
      'hashtags in a block of their own',
      '## Tags and hashtags\n```\nred kite, a320, sea cliffs\n```\n```\n#Kite #A320\n```\n',
    ],
  ])('finds the tags: %s', (_, text) => {
    const p = readCopy('youtube-x.md', `# X\n\n${text}`);
    const tags = p.parts.filter((x) => x.label.startsWith('Tags'));
    expect(tags).toEqual([
      { label: 'Tags', text: 'red kite, a320, sea cliffs', count: 28, limit: 500 },
    ]);
    expect(p.notes).not.toContain('red kite');
    const hashtags = p.parts.find((x) => x.label === 'Hashtags')?.text ?? p.notes;
    if (text.includes('#Kite')) expect(hashtags).toContain('#Kite #A320');
  });
  it('takes no other words for tags', () => {
    const p = readCopy(
      'short-x.md',
      '# X\n\n- Tags: none\n\n## Tags\n\nThere are none, as nobody could say what fits.\n\nHashtags: #Kite\n\n## Pinned comment\n\nWhere next, north or south?\n',
    );
    expect(p.parts).toEqual([]);
    expect(p.notes).toContain('as nobody could say');
    expect(p.notes).toContain('Where next');
  });
});

describe('looking at changes before they are taken', () => {
  const film = (): Cut =>
    withIds(
      edlSchema.parse({
        intro: { seg: 'a', in: 0, out: 6, title: 'Home' },
        clips: [
          { seg: 'a', in: 10, out: 20, phase: 'Taxi' },
          { seg: 'a', in: 30, out: 50, phase: 'Climb', title: 'Up' },
        ],
        outro: { seg: 'a', in: 80, out: 90, title: 'There' },
      }),
    );
  const why = 'x';
  it('knows a change that changes nothing', () => {
    const says = (op: Op) => changesFilm(film(), op);
    expect(
      says({ op: 'change', clip: 'c2', set: { title: 'Up', pip: 'auto', speed: 1 }, why }),
    ).toBe(false);
    expect(says({ op: 'remove', clip: 'gone', why })).toBe(false);
    expect(says({ op: 'move', clip: 'c2', after: 'c1', why })).toBe(false);
    expect(says({ op: 'change', clip: 'c2', set: { title: 'Higher' }, why })).toBe(true);
    expect(says({ op: 'change', clip: 'outro', set: { out: 88 }, why })).toBe(true);
  });
  it('tells the problems a change would bring, and not those that are there already', () => {
    const best = [{ id: 'a@30', seg: 'a', t0: 31, t1: 49, title: 'The wing' }];
    const ops: Op[] = [
      { op: 'change', clip: 'c1', set: { speed: 4 }, why },
      { op: 'change', clip: 'c2', set: { speed: 4 }, why },
      { op: 'change', clip: 'c2', set: { out: 40 }, why },
      { op: 'change', clip: 'c1', set: { out: 200 }, why },
    ];
    const found = reviewOps(film(), ops, { a: 100 }, best).map((p) => p.length);
    expect(found).toEqual([0, 2, 1, 1]);
    // The film has already lost that shot.
    const without = { ...film(), clips: film().clips.slice(0, 1) };
    expect(reviewOps(without, [ops[0]!], { a: 100 }, best)).toEqual([[]]);
  });
  it('knows which film shows a change, and where', () => {
    const add = (out: number): Op => ({
      op: 'add',
      after: 'c1',
      set: { seg: 'a', in: 60, out },
      why,
    });
    const seen = seenAt(film(), [
      { op: 'change', clip: 'intro', set: { out: 5 }, why },
      { op: 'change', clip: 'c1', set: { out: 15 }, why },
      { op: 'remove', clip: 'c1', why },
      add(65),
      add(70),
    ]);
    expect(seen.map((x) => `${x.side} ${x.clip}`)).toEqual([
      'after intro',
      'before c1', // a later step takes it out
      'before c1',
      'after c3',
      'after c4',
    ]);
  });
  it('counts the choices made since the house style was last looked at', () => {
    const row = (did: 'asked' | 'accepted' | 'rejected' | 'learned') => ({
      at: 1,
      did,
      what: '',
      why: '',
    });
    expect(decided([row('accepted'), row('learned'), row('asked'), row('rejected')])).toBe(1);
    expect(decided([row('accepted'), row('asked'), row('rejected')])).toBe(2);
  });
  it('goes as far after landing as was chosen', () => {
    expect((['nothing', 'cut', 'critic'] as const).map((c) => landingSteps(c))).toEqual([
      [],
      ['cut'],
      ['cut', 'critic'],
    ]);
    expect(landingSteps('nothing', true)).toEqual([]);
    expect(landingSteps('cut', true)).toEqual(['charts', 'cut']);
  });
});

it('lays the user’s words out in two lines', () => {
  expect(headlineOf(' Night  or day? ')).toEqual(['NIGHT', 'OR DAY?']);
  expect(headlineOf('Tenerife to Agadir at dawn')).toEqual(['TENERIFE TO', 'AGADIR AT DAWN']);
  expect(headlineOf('Madeira')).toEqual(['MADEIRA']);
  expect(isUpright('short-1-x.md', undefined)).toBe(true);
  expect(isUpright('highlight-x.md', 'highlight')).toBe(false);
  expect(isUpright('x.md', '2')).toBe(true);
});
