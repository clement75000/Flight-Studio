import { describe, expect, it } from 'vitest';
import {
  kindOfFile,
  madeAgain,
  ownBytes,
  prepareNeed,
  renderNeed,
  roomState,
  sharedBytes,
} from './storage';

const takes = new Set(['01-take', 'my.flight']);

describe('what may be removed', () => {
  it('names each file the app makes again', () => {
    const again = {
      'segments/01-take.game.mp4': 'copies',
      'segments/01-take.mp4': 'copies',
      'segments/01-take.pip.mp4': 'copies',
      'segments/01-take.game.mp4.cuts.json': 'copies',
      'segments/my.flight.game.mp4': 'copies',
      'studio/takes/01-take.proxy.mp4': 'previews',
      'studio/takes/01-take.thumbs.jpg': 'previews',
      'studio/takes/01-take.wave.png': 'previews',
      'studio/takes/01-take.json': 'previews',
      'studio/takes/01-take.copied': 'previews',
      'studio/sheets/01-take-1.jpg': 'sheets',
      'studio/sheets/_film-2.jpg': 'sheets',
      'edit/clip-00.mp4': 'work',
      'edit/join-01.mp4': 'work',
      'edit/join.wav': 'work',
      'studio/picture.mp4': 'work',
      'studio/music/music.wav': 'work',
      'studio/mix.mp4': 'leftovers',
      'studio/mix-voice.mp4': 'leftovers',
      'studio/mix-words.mp4': 'leftovers',
      'studio/short-render.mp4': 'leftovers',
      'studio/short-branded.mp4': 'leftovers',
      'studio/sheets/_short-3-2.jpg': 'sheets',
      'studio/sheets/_chart-gcts-star-2.jpg': 'sheets',
      'edit/short/grid-00.png': 'work',
      'edit/short/p03.mp4': 'work',
      'edit/short/caption-03.png': 'work',
      'edit/short/caption-03.html': 'work',
      'edit/short/join.wav': 'work',
      'studio/mix.mp4.effects.json': 'leftovers',
      'studio/mix-voice.mp4.cues.json': 'leftovers',
      'studio/mix.mp4.mix.wav': 'leftovers',
      'studio/preview.mp4': 'leftovers',
      'studio/render.mp4': 'leftovers',
      'studio/cover.part.jpg': 'leftovers',
      'studio/01-take.join.mkv': 'leftovers',
      'studio/source/my-flight.mp4.part': 'leftovers',
      'video/01-take/game.mkv.part': 'leftovers',
      'segments/_opener.mp4': 'leftovers',
      'segments/_outro.game.mp4': 'leftovers',
      'studio/bookends/segments/take-1.game.mp4': 'leftovers',
      'studio/bookends/package/bookends/title.mov': 'work',
      'studio/bookends/highlight/segments/take-1.mp4': 'leftovers',
      'studio/bookends/highlight/package/bookends/title.mov': 'work',
      'studio/bookends/package/bookends/outro.mov': 'work',
    };
    for (const [path, kind] of Object.entries(again))
      expect(madeAgain(path, takes), path).toBe(kind);
  });
  it('leaves everything else alone', () => {
    for (const path of [
      // An opening made with the skill is the user's own.
      'segments/opener.mp4',
      'segments/outro.game.mp4',
      'package/bookends/title.mov',
      'studio/bookends/title.png',
      'studio/bookends/highlight/title.png',
      'video/01-take/game.mkv',
      'video/01-take/game-fixed.mkv',
      'video/01-take/game.wav',
      'video/01-take/app.mkv',
      'video/01-take/holiday.mp4.part',
      'studio/source/my-flight.mp4',
      'marks.jsonl',
      'edl.json',
      'final.mp4',
      'final.chapters.txt',
      'publish/youtube.md',
      'publish/clip-00.mp4',
      'logs/01-take.telemetry.jsonl',
      'studio/flight.json',
      'studio/sound.json',
      'studio/narration.json',
      'studio/shorts.json',
      'shorts/short-1.mp4',
      'edit/short/mine.png',
      'studio/charts.json',
      'assets/charts/gcts-star.pdf',
      'assets/plain/gcts-star.png',
      'assets/gcts-star.png',
      'studio/effects.json',
      'music/effects/wind.mp3',
      'studio/voice/0123456789abcdef.mp3',
      'final.srt',
      'studio/music/music.json',
      'music/own/my song.mp3',
      'music/full/music.wav',
      'music/samples/folk-s1/sample.wav',
      'studio/upload-1.part',
      'studio/freed.json',
      'studio/spent.jsonl',
      'studio/shotplan.json',
      'studio/proposal.json',
      'studio/rejected.json',
      'studio/chats/x.jsonl',
      'studio/history/edl-1.json',
      'studio/health/01-take.json',
      'studio/takes/01-take.poster.jpg',
      'studio/cover.jpg',
      'studio/takes/01-take.speech.json',
      'studio/takes/01-take.speech.srt',
      // Not a take that was prepared here: an opener brought in with a cut, or the user's own file.
      'segments/opener.game.mp4',
      'segments/opener.mp4',
      'segments/01-take.game.mp4.bak',
      'segments/sub/01-take.game.mp4',
      'SEGMENTS/01-take.game.mp4',
      'studio/takes/opener.proxy.mp4',
      'studio/sheets/opener-1.jpg',
      'edit/clip-intro.mp4',
      'edit/short/clip-00.mp4',
      '../segments/01-take.game.mp4',
      'other/../segments/01-take.game.mp4',
      '01-take.game.mp4',
      '',
    ])
      expect(madeAgain(path, takes), path).toBeNull();
  });
});

it('sorts files into recordings, editing files, films and the rest', () => {
  const kinds = [
    'video/a/game.mkv',
    'studio/source/a.mp4',
    'studio/source/a.mp4.part',
    'segments/a.game.mp4',
    'edit/clip-00.mp4',
    'studio/takes/a.json',
    'studio/render.mp4',
    'final.mp4',
    'publish/miniatures/1.jpg',
    'logs/a.log',
    'studio/flight.json',
  ].map(kindOfFile);
  expect(kinds).toEqual([
    'recordings',
    'recordings',
    ...Array<string>(5).fill('editing'),
    'films',
    'films',
    'other',
    'other',
  ]);
  const part = { own: 1, shared: 2 };
  const s = { recordings: part, editing: part, films: part, other: part, freeable: 0 };
  expect([ownBytes(s), sharedBytes(s)]).toEqual([4, 8]);
});

describe('room', () => {
  const footage = {
    seconds: 6000,
    game: 4.3e9,
    sound: 1.2e9,
    app: false,
    recorded: true,
    mended: false,
    copied: false,
  };
  it('knows what a 100-minute flight takes', () => {
    const alone = prepareNeed([footage]);
    expect(alone.guess / 1e9).toBeCloseTo(6.6 + 1.2 + 5.5, 0);
    const app = prepareNeed([{ ...footage, app: true }]);
    expect(app.guess / 1e9).toBeCloseTo(6.6 + 1.2 + 4.3 + 3, 0);
    expect(prepareNeed([{ ...footage, app: true, mended: true }]).guess).toBeLessThan(app.guess);
    expect(prepareNeed([{ ...footage, copied: true }]).guess).toBeLessThan(1e9);
    expect(prepareNeed([{ ...footage, recorded: false }]).guess).toBeCloseTo(6.6e9, -8);
    // What passes is there for one take at a time.
    expect(prepareNeed([footage, footage]).guess).toBeLessThan(alone.guess * 2);
    expect(prepareNeed([footage, { ...footage, seconds: null }]).known).toBe(false);
  });
  it('refuses only what can’t fit, and warns when it is tight', () => {
    const need = { sure: 10e9, guess: 6e9, known: true };
    expect([100e9, 20e9, 14e9, 12e9, null].map((free) => roomState(free, need))).toEqual([
      'ok',
      'tight',
      'tight',
      'no',
      'ok',
    ]);
    expect(roomState(12e9, { ...need, known: false })).toBe('tight');
    expect(roomState(9e9, { ...need, known: false })).toBe('no');
  });
  it('counts the last render’s files as room for the next', () => {
    expect(renderNeed(600, 0).guess).toBeGreaterThan(renderNeed(600, 1e9).guess);
    expect(renderNeed(600, 1e12).guess).toBeGreaterThan(0);
  });
});
