import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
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
import { blocks, flightUrl, isOn, keys, media, post, queries, useDo, useJob } from '../shared/api';
import { Fold } from '../shared/Fold';
import { clock, size } from '../shared/format';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useDraft } from './draft';
import { highlightQuery, reached, useReview } from './review';
import { Sides } from './Sides';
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
  const { data, error } = useQuery(highlightQuery(v.id));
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
  const { side, goal, waiting, turn } = useReview(v);
  const proposed = waiting?.highlight ?? null;
  const after = side === 'after' && proposed !== null;
  const film = after ? proposed.after : cut;
  const p = useCutPlayer(v, film, tune ? UNDER_MUSIC : 1);
  // The pages of the highlight, not those of the film.
  const own = { ...v, cut: now.cut, screens: saved.screens };
  useDrawnPages(own);
  const make = useMutation({
    mutationFn: () => post<Job>(`${flightUrl(v.id)}/highlight/make`),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const busy = isOn(useJob(v.id)) || make.isPending;
  // The finished video plays while it is up to date, until the user asks for the preview of that same video.
  const [previewOf, setPreviewOf] = useState<number | null>(null);
  const ready = saved.current ? saved.file : null;
  const finished = after || previewOf === saved.at ? null : ready;
  const toPreview = () => {
    setPreviewOf(saved.at);
  };
  // Also when a video is done while its preview plays: they would be heard together.
  const { pause } = p;
  useEffect(() => {
    if (finished) pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when what plays changes
  }, [finished]);
  // Claude's panel asks for a clip, or the other one is chosen: it is shown once that one plays.
  if (goal?.on === 'highlight' && previewOf !== saved.at) setPreviewOf(saved.at);
  useEffect(() => {
    if (goal?.on !== 'highlight') return;
    const at = p.placed.find((x) => x.id === goal.clip);
    if (at) {
      p.pause();
      p.show({ kind: 'film', at: Math.max(at.from, Math.min(at.to - 0.05, at.from + goal.into)) });
    }
    reached();
  });
  const set = (to: Cut) => {
    p.pause();
    toPreview();
    edit.change({ cut: to });
  };
  // The clip that plays stays in sight in its list, which moves by itself only where it scrolls by itself.
  const room = useRef<HTMLDivElement>(null);
  const here = finished ? undefined : p.current?.id;
  useEffect(() => {
    const box = room.current;
    const row = box?.querySelector('[aria-current=true]');
    if (!box || !row || box.scrollHeight <= box.clientHeight) return;
    const [r, b] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
    if (r.top < b.top) box.scrollTop += r.top - b.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }, [here]);
  const length = highlightLength(cut, v);
  return (
    <div className="highlight">
      <section className="highlight-main" aria-label="Highlight of this flight">
        <div className="highlight-player">
          {/* Only hidden: the player keeps its footage and its place. */}
          <div className="highlight-screen" hidden={finished !== null}>
            <Screen v={own} cut={film} p={p} said="" />
          </div>
          {finished && (
            <div className="highlight-screen">
              <video
                controls
                playsInline
                preload="metadata"
                aria-label="The highlight"
                src={media(v.id, finished, Math.round(saved.at))}
              />
            </div>
          )}
          <div className="row">
            {!finished && (
              <>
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
              </>
            )}
            {proposed && (
              <Sides
                label="Which highlight plays"
                side={after ? 'after' : 'before'}
                change={(to) => {
                  const here = p.current;
                  toPreview();
                  turn(
                    to,
                    here && { on: 'highlight', clip: here.id, into: p.where.at - here.from },
                  );
                }}
              />
            )}
            {ready && !after && (
              <div className="tabs highlight-which" role="group" aria-label="What plays">
                <button type="button" aria-pressed={!finished} onClick={toPreview}>
                  Preview
                </button>
                <button
                  type="button"
                  aria-pressed={finished !== null}
                  onClick={() => {
                    setPreviewOf(null);
                  }}
                >
                  Finished video
                </button>
              </div>
            )}
          </div>
        </div>
        {tune && <PreviewMusic id={v.id} tune={tune} p={p} />}
        {edit.error && <Trouble>Your last change is not saved. {errorText(edit.error)}</Trouble>}
        {/* What these are about is the highlight as it is, not as Claude would have it. */}
        {!after && (!saved.current || saved.file) && (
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
              <>
                <FileKey id={v.id} path={saved.file} at={saved.at} name="the highlight" />
                <span className="quiet time">{size(saved.bytes)}</span>
              </>
            )}
          </div>
        )}
        {make.error && <Trouble>{errorText(make.error)}</Trouble>}
        {!after && (saved.problems.length > 0 || length) && (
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
          .
          {!finished && (
            <>
              {' '}
              This plays the previews
              {tune
                ? tuneAt(tune, 0, p.seconds, 0).repeats
                  ? ' with the music repeated. The video has it made to fit'
                  : ' with the music'
                : saved.music && music && ', and the music once the video has been made'}
              .
            </>
          )}
        </p>
        <div className="row highlight-music">
          {saved.music && !after && (
            <label className="tick">
              <input
                type="checkbox"
                checked={music}
                onChange={(e) => {
                  toPreview();
                  edit.change({ music: e.target.checked });
                }}
              />
              <span>With the music of the film</span>
            </label>
          )}
          {saved.file && saved.credit && <Words words={[saved.credit]} />}
        </div>
      </section>
      <section className="pick-column" aria-labelledby="highlight">
        <h2 id="highlight">Highlight of this flight</h2>
        <p>{now.story}</p>
        {after && (
          <p>
            <strong>With Claude’s changes, in yellow.</strong>{' '}
            <span className="quiet">To edit, go back to Before.</span>
          </p>
        )}
        <div className="pick-room" ref={room}>
          <HighlightClips
            v={v}
            cut={film}
            locked={after}
            changed={proposed?.changed[after ? 'after' : 'before']}
            on={here}
            set={set}
            show={(id) => {
              const at = p.placed.find((x) => x.id === id);
              if (!at) return;
              toPreview();
              p.show({ kind: 'film', at: at.from });
            }}
          />
          <Ask v={v} again />
        </div>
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
