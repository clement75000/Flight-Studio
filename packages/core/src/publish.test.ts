import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kitChoicesSchema, type KitChoices } from './kit';
import { choicesIn, chosenFor, idOf, pieceOf, publishSchema, readPublish } from './publish';

/** The studio skill's own examples, which the other apps are tested with as well. */
const EXAMPLES = join(
  import.meta.dirname,
  '../../../tests/fakes/skills/studio/references/publish-schema/examples',
);
const examples = (kind: 'good' | 'bad') =>
  readdirSync(join(EXAMPLES, kind)).map(
    (f) =>
      [
        f.replace('.json', ''),
        JSON.parse(readFileSync(join(EXAMPLES, kind, f), 'utf8')) as Record<string, unknown>,
      ] as const,
  );
const good = (stem: string) => publishSchema.parse(examples('good').find(([n]) => n === stem)![1]);
const choices = (x: Partial<KitChoices> = {}) => kitChoicesSchema.parse(x);

describe('the file of a video to post', () => {
  it.each(examples('good'))('takes %s', (stem, x) => {
    expect(readPublish(stem, x)).toEqual({ video: x });
    expect(pieceOf(publishSchema.parse(x)).parts.length).toBeGreaterThan(1);
  });
  it.each(examples('bad'))('refuses %s', (_, x) => {
    expect(readPublish(String(x['id']), x)).toHaveProperty('fault');
  });
  it('says what is wrong, and goes by its own name', () => {
    const x = good('short-pompeii');
    expect(readPublish('short-rome', x)).toEqual({ fault: 'id is short-pompeii, not short-rome' });
    const youtube = { ...x.youtube, title: '' };
    expect(readPublish(x.id, { ...x, youtube })).toMatchObject({
      fault: expect.stringMatching(/^youtube\.title: /) as string,
    });
    expect(readPublish(x.id, null)).toHaveProperty('fault');
    // What a newer app adds is no mistake.
    expect(readPublish(x.id, { ...x, later: 1 })).toMatchObject({ video: { later: 1 } });
  });

  it('offers what there is to paste', () => {
    const film = pieceOf(good('youtube-madeira-tenerife'));
    expect(film).toMatchObject({
      file: 'youtube-madeira-tenerife.md',
      title: 'YouTube: Madeira to Tenerife | MSFS',
      video: 'videos/madeira-tenerife.mp4',
      pick: 'miniatures/madeira-tenerife-thumb-1-runway.jpg',
    });
    // A post for Reddit has a title too, which is none for YouTube.
    expect(film.parts.map((p) => [p.label, p.limit])).toEqual([
      ['Title', 100],
      ['Title 2', 100],
      ['Description', 5000],
      ['Tags', 500],
      ['Reddit headline', 40000],
      ['Reddit', 40000],
    ]);
    expect(film.notes).toContain('Made for kids: no');
    expect(film.notes).toContain('The music is for YouTube only.');
    const short = pieceOf(good('short-2-madeira-wind'));
    expect(short.parts.map((p) => p.label)).toContain('TikTok caption');
    expect(short.holes).toEqual(['[LINK TO THE FULL FLIGHT]']);
  });
  it('has a name among the posted videos only when it is about one video', () => {
    expect(idOf('short-1-wind.md')).toBe('short-1-wind');
    expect(idOf('social.md')).toBeNull();
    expect(idOf('1')).toBeNull();
  });
});

describe('what the user chose, in that file', () => {
  const x = good('youtube-madeira-tenerife');
  const file = `${x.id}.md`;
  const [one, two] = x.youtube.titles as [string, string];
  const first = x.pictures.all[0]!;
  const mine = 'miniatures/madeira-tenerife-own-1.jpg';
  const there = [first, mine];

  it('is Claude’s first until something is chosen', () => {
    expect(chosenFor(x, choices(), [first], first)).toEqual({
      title: one,
      pick: first,
      all: [first],
    });
    expect(choicesIn(x, choices())).toEqual(choices());
  });
  it('is one of Claude’s titles, or the user’s own', () => {
    const title = (c: Partial<KitChoices>) => chosenFor(x, choices(c), there, first).title;
    expect(title({ titles: { [file]: two } })).toBe(two);
    expect(title({ titles: { [file]: 'Mine' }, own: { [file]: ' Mine ' } })).toBe('Mine');
    // One of an earlier kit, or one YouTube does not take.
    expect(title({ titles: { [file]: 'Gone' } })).toBe(one);
    const long = 'x'.repeat(101);
    expect(title({ titles: { [file]: long }, own: { [file]: long } })).toBe(one);
  });
  it('is a picture that is there, with the user’s own among them', () => {
    const c = choices({ pictures: { [file]: mine } });
    expect(chosenFor(x, c, there, first)).toMatchObject({ pick: mine, all: [first, mine] });
    expect(chosenFor(x, c, [first], first)).toMatchObject({ pick: first, all: [first] });
    expect(chosenFor(x, c, [], null)).toMatchObject({ pick: null, all: [] });
  });
  it('is read from the file, whoever wrote it there', () => {
    const now = (youtube: object, kept: Partial<KitChoices> = {}, pick = first) =>
      choicesIn(
        { ...x, youtube: { ...x.youtube, ...youtube }, pictures: { pick, all: there } },
        choices(kept),
      );
    expect(now({ title: two }).titles).toEqual({ [file]: two });
    expect(now({ title: 'Elsewhere' })).toMatchObject({
      titles: { [file]: 'Elsewhere' },
      own: { [file]: 'Elsewhere' },
    });
    // A title of their own that is not chosen now is still there to choose.
    expect(now({}, { titles: { [file]: one }, own: { [file]: 'Mine' } })).toMatchObject({
      titles: { [file]: one },
      own: { [file]: 'Mine' },
    });
    expect(now({}, { pictures: { [file]: first } }, mine).pictures).toEqual({ [file]: mine });
    // Too long for the file: it waits beside it until it is shorter.
    const long = { titles: { [file]: 'x'.repeat(101) }, own: { [file]: 'x'.repeat(101) } };
    expect(now({}, long)).toEqual(choices(long));
  });
});
