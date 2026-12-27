import { expect, it } from 'vitest';
import { settingsSchema } from './api';
import { thinkingFor } from './may';

it('gives a kind of work its own model and effort, each on its own, or those for everything', () => {
  const s = settingsSchema.parse({
    model: 'opus',
    effort: 'high',
    work: { note: { model: 'haiku' }, critic: { model: 'fable', effort: 'max' } },
  });
  expect(thinkingFor(s, 'note')).toEqual({ model: 'haiku', effort: 'high' });
  expect(thinkingFor(s, 'critic')).toEqual({ model: 'fable', effort: 'max' });
  expect(thinkingFor(s, 'cut')).toEqual({ model: 'opus', effort: 'high' });
  expect(thinkingFor(settingsSchema.parse({}), 'cut')).toEqual({ model: '', effort: '' });
});

it('takes only kinds of work, models and efforts that there are', () => {
  for (const wrong of [
    { work: { shell: { model: 'opus' } } },
    { work: { cut: { model: '--resume' } } },
    { effort: 'all' },
  ])
    expect(settingsSchema.safeParse(wrong).success).toBe(false);
});
