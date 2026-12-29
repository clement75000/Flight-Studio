import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { checkShort, type FlightView, type Job, type ShortsView } from '@flight-studio/core';
import { blocks, call, flightUrl, isOn, keys, post, queries, useDo, useJob } from '../shared/api';
import { Fold } from '../shared/Fold';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useDraft } from './draft';
import { useView } from './FlightFrame';
import { HighlightPart } from './HighlightPart';
import { reached, shortsQuery, shortTakes, useReview, type Goal } from './review';
import { ShortDetail } from './ShortDetail';
import { ShortList } from './ShortList';
import { Sides } from './Sides';
import { Icon } from '../shared/Icon';

const PARTS = [
  { id: 'shorts', name: 'Shorts', icon: 'shorts' },
  { id: 'highlight', name: 'Highlight', icon: 'film' },
] as const;

/** Films beside the film: vertical Shorts, and a highlight. */
export function ShortsPage() {
  const v = useView();
  const [open, setOpen] = useTab(['shorts', 'highlight']);
  return (
    <>
      <Tabs label="What to make" tabs={PARTS} open={open} onOpen={setOpen} />
      <TabPanel key={open} id={open} className="stack fills">
        {open === 'highlight' ? <HighlightPart v={v} /> : <ShortsPart v={v} />}
      </TabPanel>
    </>
  );
}

/** Claude's ideas, the user's changes, and the videos made of them. */
function ShortsPart({ v }: { v: FlightView }) {
  const { data, error } = useQuery(shortsQuery(v.id));
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  if (!data) return null;
  if (!v.cut && data.shorts.list.length === 0)
    return (
      <div className="empty">
        <h2>Shorts come after the cut</h2>
        <p>The cut tells Claude what this flight is about. The Shorts then use all its footage.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          <Icon name="scissors" />
          Go to the cut
        </Link>
      </div>
    );
  return <Listed key={v.id} v={v} saved={data} />;
}

function Listed({ v, saved }: { v: FlightView; saved: ShortsView }) {
  const edit = useDraft(v.id, 'shorts', saved.shorts);
  const { list } = edit.value;
  /** The chosen Short and shot. `at`: the video there was then, as one made since is shown first. */
  const [pick, setPick] = useState({ short: '', shot: '', at: 0 });
  const { side, goal, waiting, turn } = useReview(v);
  const proposed = waiting?.shorts ?? null;
  const after = side === 'after' && proposed !== null;
  const takes = shortTakes(v, saved.apps);
  const madeAt = (id: string) => saved.views.find((x) => x.id === id)?.at ?? 0;
  // Claude's panel asks for a shot: its Short opens with it in the picture.
  const [met, setMet] = useState<Goal | null>(null);
  if (goal?.on === 'shorts' && goal !== met) {
    const short = goal.short ?? '';
    setMet(goal);
    setPick({ short, shot: goal.clip, at: madeAt(short) });
  }
  useEffect(() => {
    if (goal?.on !== 'shorts') return;
    document.getElementById('short')?.scrollIntoView({ block: 'nearest' });
    reached();
  });
  const chosen = list.find((s) => s.id === pick.short) ?? list[0];
  /** What Claude proposes for one of them. */
  const forShort = (id: string) => {
    const to = proposed?.after.find((x) => x.id === id);
    if (!proposed || !to || !waiting?.proposal.shorts.some((c) => c.op.short === id)) return null;
    return {
      to: after ? to : null,
      ...(after ? checkShort(to, takes, waiting.cut) : { seconds: 0, problems: [] }),
      changed: proposed.changed[after ? 'after' : 'before'],
    };
  };
  const make = useMutation({
    mutationFn: (which: readonly string[]) =>
      post<Job>(`${flightUrl(v.id)}/shorts/make`, { which }),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const remove = useMutation({
    mutationFn: (short: string) => call('DELETE', `${flightUrl(v.id)}/shorts/${short}`),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.shorts(v.id) }),
  });
  const job = useJob(v.id);
  const busy = isOn(job) || make.isPending;
  const wait = list
    .map((s) => saved.views.find((x) => x.id === s.id))
    .filter((x) => x && !x.current && !x.problems.some((p) => p.stops))
    .map((x) => x?.id ?? '');
  if (!chosen)
    return (
      <div className="narrow">
        <Ask id={v.id} again={false} busy={busy || !v.cut} />
      </div>
    );
  return (
    <div className="shorts">
      <section className="pick-column" aria-labelledby="shorts">
        <div className="row shorts-head">
          <h2 id="shorts" className="grow">
            Shorts of this flight
          </h2>
          {proposed && (
            <Sides
              label="Which Shorts are shown"
              side={after ? 'after' : 'before'}
              change={(to) => {
                turn(to);
              }}
            />
          )}
          {wait.length > 1 && (
            <Key
              icon="film"
              look="main"
              disabled={busy}
              onClick={() => {
                make.mutate(wait);
              }}
            >
              Make {wait.length} videos
            </Key>
          )}
        </div>
        {after && (
          <p>
            <strong>With Claude’s changes, in yellow.</strong>{' '}
            <span className="quiet">To edit, go back to Before.</span>
          </p>
        )}
        {edit.error && <Trouble>Your last change is not saved. {errorText(edit.error)}</Trouble>}
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        {remove.error && <Trouble>It was not deleted. {errorText(remove.error)}</Trouble>}
        <div className="pick-room">
          <ShortList
            v={v}
            list={list}
            views={saved.views}
            chosen={chosen.id}
            changed={new Set(waiting?.proposal.shorts.map((c) => c.op.short))}
            choose={(short) => {
              setPick({ short, shot: '', at: 0 });
            }}
          />
          <Ask id={v.id} again busy={busy || !v.cut} />
        </div>
      </section>
      <article className="short" id="short" aria-labelledby="short-name">
        <ShortDetail
          key={chosen.id}
          v={v}
          s={chosen}
          view={saved.views.find((x) => x.id === chosen.id)}
          proposed={forShort(chosen.id)}
          shot={pick.short === chosen.id && pick.at === madeAt(chosen.id) ? pick.shot : ''}
          pick={(shot) => {
            setPick({ short: chosen.id, shot, at: madeAt(chosen.id) });
          }}
          apps={saved.apps}
          music={saved.music}
          noBranding={saved.noBranding}
          busy={busy}
          alone={wait.length < 2}
          change={(to) => {
            edit.change({ list: list.map((x) => (x.id === chosen.id ? { ...x, ...to } : x)) });
          }}
          make={() => {
            make.mutate([chosen.id]);
          }}
          remove={() => {
            remove.mutate(chosen.id);
          }}
        />
      </article>
    </div>
  );
}

function Ask({ id, again, busy }: { id: string; again: boolean; busy: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(id);
  const form = (
    <>
      <p>
        Claude looks for small stories in all the footage, and frames each shot so that the aircraft
        stays whole.
        {again
          ? ' New ones come below the ones you have.'
          : ' You change them, then make their videos.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate({ kind: 'shorts', text });
        }}
      >
        <Field label="What should they be about? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="The turn before the landing"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy || ask.isPending}
        >
          Ask Claude
        </Key>
      </form>
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      <Usual of={[{ kind: 'Shorts' }, { kind: 'Shorts, framing', name: 'Framing' }]} />
    </>
  );
  return again ? (
    <Fold panel as="h3" icon="shorts" title="More Shorts">
      {form}
    </Fold>
  ) : (
    <Panel icon="shorts" title="Three Shorts">
      {form}
    </Panel>
  );
}
