import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { changesToFilm, type FlightView, type Moment } from '@flight-studio/core';
import { isOn, useAppState, useDo, useJob } from '../shared/api';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { Route, RouteHead } from '../flights/Route';
import { FirstCut } from './FirstCut';
import { KeepFormat } from './KeepFormat';
import { useView } from './FlightFrame';
import { afterwards, shownAt } from './log';
import { Moments, type Kind } from './Moments';
import { OriginOffer } from './OriginCut';
import { Quality, Take, TakeName } from './Take';
import { Icon } from '../shared/Icon';

/** Whether this flight is being recorded now. */
function useLive(v: FlightView): boolean {
  const r = useAppState().data?.recording;
  return r?.flight === v.id && ['starting', 'recording', 'finishing'].includes(r.state);
}
const usePreparing = (v: FlightView): boolean => {
  const [asked, brought] = [useJob(v.id, 'prepare'), useJob(v.id, 'import')];
  return isOn(asked) || isOn(brought);
};

export function LogPage() {
  const v = useView();
  const live = useLive(v);
  const preparing = usePreparing(v);
  const video = useRef<HTMLVideoElement>(null);
  const [seg, setSeg] = useState('');
  const [place, setPlace] = useState({ seg: '', at: 0, picked: '' });
  const [broken, setBroken] = useState('');
  const [chosen, setKind] = useState<Kind>('all');
  const take = v.takes.find((t) => t.seg === seg) ?? v.takes[0];
  const recordKey = `/record?flight=${encodeURIComponent(v.id)}`;
  if (live && !v.takes.some((t) => t.ready)) return <Live />;
  if (!take)
    return (
      <div className="empty">
        <h2>Nothing is recorded here yet</h2>
        <p>Once you have flown, you watch the footage here and find its moments.</p>
        <Link className="key main" to={recordKey}>
          <Icon name="record" />
          Record a take
        </Link>
      </div>
    );
  const all = v.moments.filter((m) => m.seg === take.seg);
  // Another take may have no moments of the kind that was chosen.
  const kind = all.some((m) => m.kind === chosen) ? chosen : 'all';
  const shown = all.filter((m) => kind === 'all' || m.kind === kind);
  const here = place.seg === take.seg ? place : { at: 0, picked: '' };
  const go = (t: number) => {
    if (video.current) video.current.currentTime = Math.max(0, Math.min(take.seconds, t));
  };
  const play = (m: Moment) => {
    setPlace({ seg: take.seg, at: m.t0, picked: m.id });
    go(m.t0);
    // Refused when it is paused again at once; a picture that can't play says so itself.
    void video.current?.play().catch(() => {});
  };
  return (
    <>
      {v.cut && (
        <section className="route-alone" aria-label="How far each video is">
          <RouteHead />
          <Route f={v} />
        </section>
      )}
      <div className="log">
        <div className="log-main">
          {v.takes.length > 1 && (
            <div className="tabs" role="group" aria-label="Takes">
              {v.takes.map((t) => (
                <button
                  key={t.seg}
                  type="button"
                  aria-pressed={t === take}
                  onClick={() => {
                    setSeg(t.seg);
                  }}
                >
                  <TakeName t={t} />
                </button>
              ))}
            </div>
          )}
          {take.ready ? (
            <Take
              v={v}
              take={take}
              shown={shown}
              at={here.at}
              setAt={(at) => {
                setPlace((was) => ({
                  seg: take.seg,
                  at,
                  picked: was.seg === take.seg ? was.picked : '',
                }));
              }}
              go={go}
              video={video}
              broken={broken === take.seg}
              setBroken={(yes) => {
                setBroken(yes ? take.seg : '');
              }}
            />
          ) : (
            <div className="empty log-place">
              <p>
                {preparing
                  ? 'The footage is being prepared. You can leave this page.'
                  : take.freed
                    ? 'The preview plays again once the editing files are made.'
                    : 'This take plays here once the footage is prepared.'}
              </p>
            </div>
          )}
          <Quality v={v} take={take}>
            {!live && (
              <Link className="key" to={recordKey}>
                <Icon name="record" />
                Record another take
              </Link>
            )}
          </Quality>
        </div>
        <div className="log-side">
          <OriginOffer v={v} />
          <Next v={v} live={live} preparing={preparing} />
          {take.ready && (
            <Moments
              all={all}
              shown={shown}
              now={shownAt(shown, here.at, here.picked)}
              kind={kind}
              setKind={setKind}
              play={play}
            />
          )}
        </div>
      </div>
    </>
  );
}

const Live = () => (
  <div className="empty">
    <h2>This flight is being recorded</h2>
    <p>You can watch it here when the recording has ended.</p>
    <Link className="key main" to="/record">
      <Icon name="record" />
      Go to the recording
    </Link>
  </div>
);

/** The one thing to do next with this flight. */
function Next({ v, live, preparing }: { v: FlightView; live: boolean; preparing: boolean }) {
  const act = useDo(v.id);
  const making = isOn(useJob(v.id, 'cut'));
  if (live)
    return (
      <Panel icon="record" title="Another take is being recorded">
        <p>The cut waits until the recording has ended.</p>
        <Link className="key main" to="/record">
          <Icon name="record" />
          Go to the recording
        </Link>
      </Panel>
    );
  if (preparing)
    return (
      <Panel title="What comes next">
        <p>
          {v.cut
            ? 'The footage is prepared first. Then the cut opens again.'
            : `The footage is prepared first. ${afterwards(v)}`}
        </p>
      </Panel>
    );
  if (v.takes.some((t) => !t.ready && !t.freed))
    return (
      <Panel icon="film" title="Prepare the footage">
        <p>
          This makes the previews you watch and cut with. It takes a few minutes, and nothing is
          asked of Claude. {!v.cut && 'Then you can ask Claude for a first cut.'}
        </p>
        <Key
          icon="film"
          look="main"
          disabled={act.isPending}
          onClick={() => {
            act.mutate({ kind: 'prepare' });
          }}
        >
          Prepare the footage
        </Key>
        {act.error && <Trouble>{errorText(act.error)}</Trouble>}
      </Panel>
    );
  if (v.freed > 0) return null;
  if (v.cut) return <Story v={v} />;
  return making ? (
    <Panel icon="scissors" title="First cut">
      <p>
        Claude finds the story and chooses the clips. It takes a few minutes, and you can leave this
        page. The film opens under Cut when it is made.
      </p>
    </Panel>
  ) : (
    <FirstCut v={v} />
  );
}

function Story({ v }: { v: FlightView }) {
  const rendered = v.films[0]?.current === true;
  const changes = changesToFilm(v.proposal);
  return (
    <Panel icon="scissors" title="The story">
      <p>{v.story || 'This flight has a cut.'}</p>
      {changes > 0 ? (
        <p>
          Claude proposes {changes === 1 ? '1 change' : `${changes} changes`} to it. Nothing changes
          until you accept.
        </p>
      ) : (
        rendered && <p>Your latest cut is rendered.</p>
      )}
      <div className="row">
        <Link className={rendered && !changes ? 'key' : 'key main'} to="cut">
          <Icon name="scissors" />
          Open the cut
        </Link>
        {rendered && !changes && (
          <Link className="key main" to="publish">
            <Icon name="upload" />
            {v.stage === 'published' ? 'Open the publish kit' : 'Go to Publish'}
          </Link>
        )}
      </div>
      {v.cut && <KeepFormat v={v} cut={v.cut} />}
    </Panel>
  );
}
