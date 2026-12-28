import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  highlightLength,
  tuneAt,
  type Cut,
  type FlightView,
  type Highlight,
  type HighlightView,
  type Job,
} from '@flight-studio/core';
import {
  blocks,
  call,
  flightUrl,
  isOn,
  keys,
  media,
  post,
  queries,
  useDo,
  useJob,
} from '../shared/api';
import { Fold } from '../shared/Fold';
import { clock, size } from '../shared/format';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useDraft } from './draft';
import { HighlightClips } from './HighlightClips';
import { useDrawnPages } from './pages';
import { useCutPlayer } from './player';
import { PreviewMusic, UNDER_MUSIC } from './PreviewMusic';
import { FileKey } from './PostList';
import { Screen } from './Screen';
import { Words } from './Words';
import { Icon } from '../shared/Icon';

/** The highlight: a short film with a cut of its own, that plays here before it is made. */
export function HighlightPart({ v }: { v: FlightView }) {
  const { data, error } = useQuery({
    queryKey: keys.highlight(v.id),
    queryFn: () => call<HighlightView>('GET', `${flightUrl(v.id)}/highlight`),
  });
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  if (!data) return null;
  if (!v.cut && !data.highlight)
    return (
      <div className="empty">
        <h2>A highlight comes after the cut</h2>
        <p>The cut tells Claude what this flight is about.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          <Icon name="scissors" />
          Go to the cut
        </Link>
      </div>
    );
  if (!data.highlight)
    return (
      <div className="narrow">
        <Ask v={v} again={false} />
      </div>
    );
  return <Made key={`${v.id} ${data.highlight.story}`} v={v} saved={data} now={data.highlight} />;
}

function Made({ v, saved, now }: { v: FlightView; saved: HighlightView; now: Highlight }) {
  const edit = useDraft<Highlight>(v.id, 'highlight', now);
  const { cut, music } = edit.value;
  const tune = music ? saved.tune : null;
  const p = useCutPlayer(v, cut, tune ? UNDER_MUSIC : 1);
  // The pages of the highlight, not those of the film.
  const own = { ...v, cut: now.cut, screens: saved.screens };
  useDrawnPages(own);
  const make = useMutation({
    mutationFn: () => post<Job>(`${flightUrl(v.id)}/highlight/make`),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const busy = isOn(useJob(v.id)) || make.isPending;
  const set = (to: Cut) => {
    p.pause();
    edit.change({ cut: to });
  };
  const length = highlightLength(cut, v);
  return (
    <div className="highlight">
      <section className="highlight-main" aria-label="Highlight of this flight">
        <div className="highlight-player">
          <div className="highlight-screen">
            <Screen v={own} cut={cut} p={p} said="" />
          </div>
          <div className="row">
            <Key
              icon={p.playing ? 'pause' : 'play'}
              onClick={() => {
                if (p.playing) p.pause();
                else p.play();
              }}
            >
              {p.playing ? 'Pause' : 'Play'}
            </Key>
            <span className="time">
              {clock(p.where.at)} of {clock(p.seconds)}
            </span>
          </div>
        </div>
        {tune && <PreviewMusic id={v.id} tune={tune} p={p} />}
        {edit.error && <Trouble>Your last change is not saved. {errorText(edit.error)}</Trouble>}
        {(!saved.current || saved.file) && (
          <div className="row">
            {!saved.current && (
              <Key
                icon="film"
                look="main"
                disabled={busy || saved.problems.length > 0}
                onClick={() => {
                  make.mutate();
                }}
              >
                {saved.file ? 'Make the video again' : 'Make the video'}
              </Key>
            )}
            {saved.file && (
              <FileKey id={v.id} path={saved.file} at={saved.at} name="the highlight" />
            )}
          </div>
        )}
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        {(saved.problems.length > 0 || length) && (
          <Trouble>
            <strong>
              {saved.problems.length ? 'It can’t be made like this' : 'It could be stronger'}
            </strong>
            <ul>
              {saved.problems.map((x) => (
                <li key={x.text}>{x.text}.</li>
              ))}
              {length && <li>{length}</li>}
            </ul>
          </Trouble>
        )}
        <p className="quiet">
          {saved.file === null
            ? 'Not made yet'
            : saved.current
              ? 'The video is up to date'
              : 'Something changed since the video was made'}
          . This plays the previews
          {tune
            ? tuneAt(tune, 0, p.seconds, 0).repeats
              ? ' with the music repeated. The video has it made to fit'
              : ' with the music'
            : saved.music && music && ', and the music once the video has been made'}
          .
        </p>
        {saved.music && (
          <label className="tick">
            <input
              type="checkbox"
              checked={music}
              onChange={(e) => {
                edit.change({ music: e.target.checked });
              }}
            />
            <span>With the music of the film</span>
          </label>
        )}
      </section>
      <section className="stack" aria-labelledby="highlight">
        <h2 id="highlight">Highlight of this flight</h2>
        <p>{now.story}</p>
        <HighlightClips
          v={v}
          cut={cut}
          on={p.current?.id}
          set={set}
          show={(id) => {
            const at = p.placed.find((x) => x.id === id);
            if (at) p.show({ kind: 'film', at: at.from });
          }}
        />
        {saved.file && (
          <Fold panel title="The finished video" says={size(saved.bytes)}>
            <video
              className="screen"
              controls
              preload="metadata"
              aria-label="The highlight"
              src={media(v.id, saved.file, Math.round(saved.at))}
            />
            {saved.credit && <Words words={[saved.credit]} />}
          </Fold>
        )}
        <Ask v={v} again />
      </section>
    </div>
  );
}

function Ask({ v, again }: { v: FlightView; again: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(v.id);
  const busy = isOn(useJob(v.id)) || ask.isPending || !v.cut;
  const form = (
    <>
      <p>
        Claude cuts the strongest moments of all the footage to one or two minutes
        {v.noOpener ? '.' : ', with an opening on the map and an end screen.'}
        {again && ' The new one takes the place of this one, with your changes to it.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate({ kind: 'highlight', text });
        }}
      >
        <Field label="What must be in it? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="The turn over the bay"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy}
        >
          {again ? 'Ask Claude again' : 'Ask Claude'}
        </Key>
      </form>
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      {v.noOpener && <p className="quiet">There is no map and no end screen. {v.noOpener}</p>}
      <Usual of={[{ kind: 'Highlight' }]} />
    </>
  );
  return again ? (
    <Fold panel icon="film" title="Another highlight" says="In place of this one">
      {form}
    </Fold>
  ) : (
    <Panel icon="film" title="The best of this flight">
      {form}
    </Panel>
  );
}
