import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  hasScreen,
  highlightLength,
  moveBy,
  patchClip,
  removeClip,
  screenSeconds,
  shotsOf,
  tuneAt,
  type Bookend,
  type Cut,
  type FlightView,
  type Highlight,
  type HighlightView,
  type Job,
  type ShotRange,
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
import { shotsIn } from './Ends';
import { Still } from './Framed';
import { useDrawnPages } from './pages';
import { Seconds } from './Place';
import { useCutPlayer } from './player';
import { PreviewMusic, UNDER_MUSIC } from './PreviewMusic';
import { FileKey } from './PostList';
import { Screen } from './Screen';
import { TextField } from './TextField';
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
  return (
    <div className="two aside">
      <section className="stack" aria-labelledby="highlight">
        <h2 id="highlight">Highlight of this flight</h2>
        {data.highlight ? (
          <Made key={`${v.id} ${data.highlight.story}`} v={v} saved={data} now={data.highlight} />
        ) : (
          <p className="quiet">
            None yet: the flight in one or two minutes, for where nobody watches the whole film.
          </p>
        )}
      </section>
      <aside className="cards">
        <Ask v={v} again={data.highlight !== null} />
      </aside>
    </div>
  );
}

function Made({ v, saved, now }: { v: FlightView; saved: HighlightView; now: Highlight }) {
  const edit = useDraft<Highlight>(v.id, 'highlight', now);
  const { cut, music } = edit.value;
  const tune = music ? saved.tune : null;
  const picture = useRef<HTMLDivElement>(null);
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
    <>
      {edit.error && <Trouble>Your last change is not saved. {errorText(edit.error)}</Trouble>}
      <p>{now.story}</p>
      <div className="highlight-screen" ref={picture}>
        <Screen v={own} cut={cut} p={p} said="" />
        {tune && <PreviewMusic id={v.id} tune={tune} p={p} />}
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
        <span className="grow time">
          {clock(p.where.at)} of {clock(p.seconds)}
        </span>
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
        {saved.file && <FileKey id={v.id} path={saved.file} at={saved.at} name="the highlight" />}
      </div>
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
      {saved.file && (
        <details>
          <summary>The finished video, {size(saved.bytes)}</summary>
          <video
            className="screen"
            controls
            preload="metadata"
            aria-label="The highlight"
            src={media(v.id, saved.file, Math.round(saved.at))}
          />
          {saved.credit && <Words words={[saved.credit]} />}
        </details>
      )}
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
      <Clips
        v={v}
        cut={cut}
        set={set}
        show={(id) => {
          const at = p.placed.find((x) => x.id === id);
          if (!at) return;
          p.show({ kind: 'film', at: at.from });
          // The clips are under the picture, which is often out of sight by then.
          picture.current?.scrollIntoView({ block: 'nearest' });
        }}
      />
    </>
  );
}

function Clips({
  v,
  cut,
  set,
  show,
}: {
  v: FlightView;
  cut: Cut;
  set: (to: Cut) => void;
  show: (id: string) => void;
}) {
  const end = (which: 'intro' | 'outro', to: Partial<Bookend>) => {
    set({ ...cut, [which]: { ...cut[which], ...to } });
  };
  /** What there is to say of an opening or an ending with several shots and a page. */
  const screen = (which: 'intro' | 'outro') =>
    hasScreen(cut[which], which)
      ? {
          screen: {
            says: shotsIn(cut, which),
            seconds: screenSeconds(cut, which),
            first: shotsOf(cut, which)[0],
            plain: () => {
              const { screen: _screen, ...plain } = cut[which];
              set({ ...cut, [which]: plain });
            },
          },
        }
      : {};
  return (
    <ol className="stack" aria-label="Clips of the highlight">
      <Clip
        v={v}
        name="Opening"
        c={cut.intro}
        needed
        {...screen('intro')}
        show={() => {
          show('intro');
        }}
        set={(to) => {
          end('intro', to);
        }}
      />
      {cut.clips.map((c, i) => (
        <Clip
          key={c.id}
          v={v}
          name={`Clip ${i + 1}`}
          c={c}
          show={() => {
            show(c.id);
          }}
          set={(to) => {
            set(patchClip(cut, c.id, to));
          }}
        >
          {i > 0 && (
            <Key
              look="quiet"
              aria-label={`Move clip ${i + 1} earlier`}
              onClick={() => {
                set(moveBy(cut, c.id, -1));
              }}
            >
              Earlier
            </Key>
          )}
          {cut.clips.length > 1 && (
            <Key
              look="quiet"
              aria-label={`Leave out clip ${i + 1}`}
              onClick={() => {
                set(removeClip(cut, c.id));
              }}
            >
              Leave out
            </Key>
          )}
        </Clip>
      ))}
      <Clip
        v={v}
        name="Ending"
        c={cut.outro}
        needed
        {...screen('outro')}
        show={() => {
          show('outro');
        }}
        set={(to) => {
          end('outro', to);
        }}
      />
    </ol>
  );
}

function Clip({
  v,
  name,
  c,
  needed = false,
  screen,
  set,
  show,
  children,
}: {
  v: FlightView;
  name: string;
  c: {
    seg: string;
    in: number;
    out: number;
    title?: string | undefined;
    sub?: string | undefined;
    why?: string | undefined;
  };
  /** It can't be without a title. */
  needed?: boolean;
  /** It has several shots and a page, in place of one shot. */
  screen?: { says: string; seconds: number; first: ShotRange | undefined; plain: () => void };
  set: (to: { in?: number; out?: number; title?: string; sub?: string }) => void;
  show: () => void;
  children?: React.ReactNode;
}) {
  const still = screen?.first ?? c;
  return (
    <li className="panel highlight-clip">
      <div className="frame-pick">
        <Still id={v.id} seg={still.seg} at={(still.in + still.out) / 2} />
      </div>
      <div className="stack">
        <div className="row">
          <h3 className="grow">
            {name}{' '}
            <span className="quiet time">{clock(screen?.seconds ?? c.out - c.in, true)}</span>
          </h3>
          <Key look="quiet" aria-label={`Show ${name.toLowerCase()}`} onClick={show}>
            Show
          </Key>
          {children}
        </div>
        {c.why && <p>{c.why}</p>}
        {screen && <p>{screen.says}.</p>}
        <Fold as="h4" title={screen ? 'Title' : 'Title and times'} says={c.title || 'No title'}>
          <TextField
            label={screen ? 'Title' : 'Title on the picture'}
            value={c.title ?? ''}
            max={80}
            needed={needed}
            set={(title) => {
              set({ title });
            }}
          />
          {screen ? (
            <>
              <TextField
                label="Line under it"
                value={c.sub ?? ''}
                max={120}
                set={(sub) => {
                  set({ sub });
                }}
              />
              <Key onClick={screen.plain}>Use one plain shot</Key>
            </>
          ) : (
            <div className="script-place">
              <Seconds
                label="Starts at, in seconds"
                value={c.in}
                max={Math.max(0, c.out - 1)}
                set={(s) => {
                  set({ in: s ?? 0 });
                }}
              />
              <Seconds
                label="Ends at, in seconds"
                value={c.out}
                max={v.takes.find((t) => t.seg === c.seg)?.seconds ?? c.out}
                set={(s) => {
                  if (s !== null) set({ out: s });
                }}
              />
            </div>
          )}
        </Fold>
      </div>
    </li>
  );
}

function Ask({ v, again }: { v: FlightView; again: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(v.id);
  const busy = isOn(useJob(v.id)) || ask.isPending || !v.cut;
  return (
    <Panel icon="film" title={again ? 'Another highlight' : 'The best of it'}>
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
    </Panel>
  );
}
