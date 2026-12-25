import { useRef, useState } from 'react';
import { Link } from 'react-router';
import type { FlightView, Moment } from '@flight-studio/core';
import { isOn, media, useDo, useJob } from '../shared/api';
import { clock, minutes } from '../shared/format';
import { Profile } from '../shared/Profile';
import { Key, Panel } from '../shared/ui';
import { FirstCut } from './FirstCut';
import { useView } from './FlightFrame';
import { OriginOffer } from './OriginCut';

const KIND: Record<Moment['kind'], string> = {
  flight: 'Flight',
  camera: 'Your shots',
  mark: 'Marked',
  app: 'App',
  speech: 'Spoken',
  problem: 'Problems',
};

export function LogPage() {
  const v = useView();
  const [seg, setSeg] = useState('');
  const take = v.takes.find((t) => t.seg === seg) ?? v.takes[0];
  const act = useDo(v.id);
  const bringing = isOn(useJob(v.id, 'import'));
  const preparing = isOn(useJob(v.id, 'prepare')) || bringing;
  if (!take)
    return (
      <div className="empty">
        <h2>Nothing is recorded here yet</h2>
        <Link className="key main" to={`/record?flight=${encodeURIComponent(v.id)}`}>
          Record a take
        </Link>
      </div>
    );
  return (
    <div className="two aside">
      <div className="stack">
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
                {t.seg} <span className="time">{clock(t.seconds)}</span>
              </button>
            ))}
          </div>
        )}
        {take.ready ? (
          <Take v={v} seg={take.seg} seconds={take.seconds} key={take.seg} />
        ) : (
          <div className="empty">
            {preparing ? (
              <p>The footage is being prepared. You can leave this page.</p>
            ) : take.freed ? (
              <p>The preview plays again once the editing files are made.</p>
            ) : (
              <>
                <p>This take is not prepared yet.</p>
                <div>
                  <Key
                    look="main"
                    onClick={() => {
                      act.mutate({ kind: 'prepare' });
                    }}
                  >
                    Prepare the footage
                  </Key>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <aside className="stack">
        <OriginOffer v={v} />
        {v.takes.every((t) => t.ready) &&
          (v.cut ? (
            <Panel title="The story">
              <p>{v.story || 'This flight has a cut.'}</p>
              <Link className="key main" to="cut">
                Open the cut
              </Link>
            </Panel>
          ) : (
            <FirstCut v={v} />
          ))}
        <Panel title="Recording quality">
          {v.takes.map((t) => (
            <p key={t.seg}>
              {v.takes.length > 1 && <strong>{t.seg}: </strong>}
              {t.health?.text ?? 'Not recorded here, so not measured.'}
            </p>
          ))}
          <p className="quiet">{minutes(v.seconds)} filmed</p>
          <Link className="key" to={`/record?flight=${encodeURIComponent(v.id)}`}>
            Record another take
          </Link>
        </Panel>
      </aside>
    </div>
  );
}

function Take({ v, seg, seconds }: { v: FlightView; seg: string; seconds: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(0);
  const [kind, setKind] = useState<Moment['kind'] | 'all'>('all');
  const all = v.moments.filter((m) => m.seg === seg);
  const kinds = [...new Set(all.map((m) => m.kind))];
  const points = v.profile.filter((p) => p.seg === seg);
  const shown = all.filter((m) => kind === 'all' || m.kind === kind);
  const go = (t: number) => {
    if (video.current) video.current.currentTime = t;
  };
  const now = shown.findLast((m) => m.t0 <= at + 0.3);
  return (
    <>
      <video
        ref={video}
        className="screen"
        src={media(v.id, `studio/takes/${seg}.proxy.mp4`)}
        controls
        onTimeUpdate={(e) => {
          setAt(e.currentTarget.currentTime);
        }}
      />
      {points.length > 1 && (
        <div className="flight-strip">
          <Profile
            points={points}
            from={0}
            to={seconds}
            top={Math.max(...points.map((p) => p.alt))}
          />
          <span className="needle" style={{ left: `${(at / seconds) * 100}%` }} />
          <input
            type="range"
            min={0}
            max={seconds}
            step={0.1}
            value={at}
            aria-label="Place in the flight"
            aria-valuetext={clock(at)}
            onChange={(e) => {
              go(Number(e.target.value));
            }}
          />
        </div>
      )}
      <section aria-label="Moments">
        {kinds.length > 1 && (
          <div className="tabs" role="group" aria-label="Show">
            {(['all', ...kinds] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                }}
              >
                {k === 'all' ? 'Everything' : KIND[k]}
              </button>
            ))}
          </div>
        )}
        {all.length === 0 && (
          <p className="quiet">
            This footage came without flight data. Claude will work from its pictures.
          </p>
        )}
        <ol className="moments">
          {shown.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                aria-current={m === now}
                onClick={() => {
                  go(m.t0);
                }}
              >
                <span className="time">{clock(m.t0)}</span>
                <span>
                  <strong>{m.title}</strong>
                  {m.detail && <span className="quiet"> {m.detail}</span>}
                  {m.must && <span className="tag">Kept whole</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
