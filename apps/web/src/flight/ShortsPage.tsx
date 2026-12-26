import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { FlightView, Job, ShortsView } from '@flight-studio/core';
import { blocks, call, flightUrl, isOn, keys, post, queries, useDo, useJob } from '../shared/api';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useDraft } from './draft';
import { useView } from './FlightFrame';
import { HighlightPart } from './HighlightPart';
import { ShortCard } from './ShortCard';

/** Films beside the film: vertical Shorts, and a highlight. */
export function ShortsPage() {
  const v = useView();
  const [params, setParams] = useSearchParams();
  const highlight = params.get('part') === 'highlight';
  return (
    <>
      <div className="tabs" role="group" aria-label="What to make">
        {[false, true].map((is) => (
          <button
            key={String(is)}
            type="button"
            aria-pressed={is === highlight}
            onClick={() => {
              setParams(is ? { part: 'highlight' } : {}, { replace: true });
            }}
          >
            {is ? 'Highlight' : 'Shorts'}
          </button>
        ))}
      </div>
      {highlight ? <HighlightPart v={v} /> : <ShortsPart v={v} />}
    </>
  );
}

/** Claude's ideas, the user's changes, and the videos made of them. */
function ShortsPart({ v }: { v: FlightView }) {
  const { data, error } = useQuery({
    queryKey: keys.shorts(v.id),
    queryFn: () => call<ShortsView>('GET', `${flightUrl(v.id)}/shorts`),
  });
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  if (!data) return null;
  if (!v.cut && data.shorts.list.length === 0)
    return (
      <div className="empty">
        <h2>Shorts come after the cut</h2>
        <p>The cut tells Claude what this flight is about. The Shorts then use all its footage.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          Go to the cut
        </Link>
      </div>
    );
  return <Listed key={v.id} v={v} saved={data} />;
}

function Listed({ v, saved }: { v: FlightView; saved: ShortsView }) {
  const edit = useDraft(v.id, 'shorts', saved.shorts);
  const { list } = edit.value;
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
  return (
    <div className="two aside">
      <section className="stack" aria-labelledby="shorts">
        <div className="row shorts-head">
          <h2 id="shorts" className="grow">
            Shorts of this flight
          </h2>
          {wait.length > 1 && (
            <Key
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
        {edit.error && <Trouble>Your last change is not saved. {errorText(edit.error)}</Trouble>}
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        {remove.error && <Trouble>It was not deleted. {errorText(remove.error)}</Trouble>}
        {list.length === 0 && (
          <p className="quiet">None yet. Ask Claude for three: you change them, then make them.</p>
        )}
        <ul className="stack" aria-label="Shorts">
          {list.map((s) => (
            <ShortCard
              key={s.id}
              v={v}
              s={s}
              view={saved.views.find((x) => x.id === s.id)}
              apps={saved.apps}
              music={saved.music}
              busy={busy}
              alone={wait.length < 2}
              change={(to) => {
                edit.change({ list: list.map((x) => (x.id === s.id ? { ...x, ...to } : x)) });
              }}
              make={() => {
                make.mutate([s.id]);
              }}
              remove={() => {
                remove.mutate(s.id);
              }}
            />
          ))}
        </ul>
      </section>
      <aside className="stack">
        <Ask id={v.id} again={list.length > 0} busy={busy || !v.cut} />
      </aside>
    </div>
  );
}

function Ask({ id, again, busy }: { id: string; again: boolean; busy: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(id);
  return (
    <Panel title={again ? 'More Shorts' : 'Three Shorts'}>
      <p>
        Claude looks for small stories in all the footage, and frames each shot so that the aircraft
        stays whole.
        {again && ' New ones come below the ones you have.'}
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
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy || ask.isPending}
        >
          Ask Claude
        </Key>
      </form>
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      <Usual of={[{ kind: 'Shorts' }, { kind: 'Shorts, framing', name: 'Framing' }]} />
    </Panel>
  );
}
