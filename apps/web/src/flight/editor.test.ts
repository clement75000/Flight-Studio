import { beforeEach, expect, it, vi } from 'vitest';
import type { Cut, FlightView } from '@flight-studio/core';
import { useServerLink } from '../shared/server-link';
import { unsaved, useEditor } from './editor';

const cut = (title: string): Cut => ({
  intro: { id: 'intro', seg: '01', in: 0, out: 2, title },
  clips: [{ id: 'c1', seg: '01', in: 2, out: 6 }],
  outro: { id: 'outro', seg: '01', in: 6, out: 8, title: 'End' },
});
const view = (id: string, revision = `${id}-1`, title = id) =>
  ({ id, revision, cut: cut(title), films: [] }) as unknown as FlightView;
const now = () => useEditor.getState();
const title = () => now().cut?.now.intro.title;
const retitle = (to: string) => {
  now().edit((c) => ({ ...c, intro: { ...c.intro, title: to } }));
};

/** What the server has been given, by flight, and what it answers next. */
let got: { id: string; title: string; on: string }[] = [];
let answer: (id: string) => Response | Promise<Response>;
const saved = (id: string) => Response.json({ revision: `${id}-${got.length + 1}` });
beforeEach(() => {
  got = [];
  answer = saved;
  useEditor.setState({ id: '', cut: null, save: 'saved', error: '', kept: {} });
  useServerLink.setState({ state: 'open' });
  vi.stubGlobal('fetch', async (url: string, o: { body: string }) => {
    const id = url.split('/')[3] ?? '';
    const b = JSON.parse(o.body) as { cut: Cut; revision: string };
    got.push({ id, title: b.cut.intro.title ?? '', on: b.revision });
    return answer(id);
  });
});
const down = () => Promise.reject(new TypeError('no answer'));

it('saves the cut that is left for another one', async () => {
  now().sync(view('a'));
  retitle('mine');
  now().sync(view('b'));
  expect(title()).toBe('b');
  await vi.waitFor(() => {
    expect(now().kept).toEqual({});
  });
  expect(got).toEqual([{ id: 'a', title: 'mine', on: 'a-1' }]);
});

it('keeps a cut that could not be saved, saves it when the server is back, and shows it again', async () => {
  answer = down;
  now().sync(view('a'));
  retitle('mine');
  expect(await now().flush()).toBe(false);
  now().sync(view('b'));
  await now().flush({ id: 'a' });
  expect(now().save).toBe('saved');
  expect(unsaved(now())).toBe(true);

  now().sync(view('a'));
  expect(title()).toBe('mine');
  expect(now().cut?.past).toHaveLength(1);
  await now().flush();
  now().sync(view('b'));
  await now().flush({ id: 'a' });

  answer = saved;
  useServerLink.setState({ state: 'lost' });
  useServerLink.setState({ state: 'open' });
  await vi.waitFor(() => {
    expect(unsaved(now())).toBe(false);
  });
  expect(got.at(-1)).toMatchObject({ id: 'a', title: 'mine' });
  expect(title()).toBe('b');
});

it('writes each cut to its own flight, also when it is left while saving', async () => {
  let done = (_: Response) => {};
  answer = (id) => (id === 'a' && got.length === 1 ? new Promise((r) => (done = r)) : saved(id));
  now().sync(view('a'));
  retitle('first');
  const first = now().flush();
  retitle('second');
  now().sync(view('b'));
  retitle('other');
  await now().flush();
  done(Response.json({ revision: 'a-9' }));
  await first;
  await vi.waitFor(() => {
    expect(now().kept).toEqual({});
  });
  expect(got).toEqual([
    { id: 'a', title: 'first', on: 'a-1' },
    { id: 'b', title: 'other', on: 'b-1' },
    { id: 'a', title: 'second', on: 'a-9' },
  ]);
  expect(now()).toMatchObject({ id: 'b', save: 'saved' });
});

it('asks which one to go on with when the cut was changed elsewhere meanwhile', async () => {
  answer = down;
  now().sync(view('a'));
  retitle('mine');
  now().sync(view('b'));
  await now().flush({ id: 'a' });
  now().sync(view('a', 'a-7', 'theirs'));
  expect(now().save).toBe('conflict');
  expect(title()).toBe('mine');
});

it('lets go of the cut of a flight that was deleted', async () => {
  answer = () => Response.json({ error: 'gone' }, { status: 404 });
  now().sync(view('a'));
  retitle('mine');
  now().sync(view('b'));
  await vi.waitFor(() => {
    expect(unsaved(now())).toBe(false);
  });
});
