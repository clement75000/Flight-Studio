import type { ReactNode, RefObject } from 'react';
import type { FlightView, Moment, TakeInfo } from '@flight-studio/core';
import { media } from '../shared/api';
import { clock } from '../shared/format';
import { Profile } from '../shared/Profile';
import { Key, Trouble } from '../shared/ui';

/** Seconds an arrow key goes along the flight; with Shift, six times that. */
const STEPS: Readonly<Record<string, number>> = {
  ArrowLeft: -5,
  ArrowDown: -5,
  ArrowRight: 5,
  ArrowUp: 5,
};

/** The picture of a take, and the flight under it. */
export function Take({
  v,
  take,
  shown,
  at,
  setAt,
  go,
  video,
  broken,
  setBroken,
}: {
  v: FlightView;
  take: TakeInfo;
  /** The moments marked on the flight. */
  shown: readonly Moment[];
  at: number;
  setAt: (at: number) => void;
  /** Shows another place of the take. */
  go: (t: number) => void;
  video: RefObject<HTMLVideoElement | null>;
  broken: boolean;
  setBroken: (broken: boolean) => void;
}) {
  const { seg, seconds } = take;
  const points = v.profile.filter((p) => p.seg === seg);
  const x = (t: number) => `${(t / seconds) * 100}%`;
  return (
    <>
      <video
        ref={video}
        className="screen"
        aria-label="The footage"
        src={media(v.id, `studio/takes/${seg}.proxy.mp4`)}
        poster={media(v.id, `studio/takes/${seg}.poster.jpg`)}
        controls
        playsInline
        onTimeUpdate={(e) => {
          setAt(e.currentTarget.currentTime);
        }}
        onLoadedData={() => {
          setBroken(false);
        }}
        onError={() => {
          setBroken(true);
        }}
      />
      {broken && (
        <Trouble
          action={
            <Key
              icon="refresh"
              onClick={() => {
                setBroken(false);
                video.current?.load();
              }}
            >
              Try again
            </Key>
          }
        >
          The preview did not load. Your recording is not touched by this.
        </Trouble>
      )}
      {points.length > 1 && (
        <div className="flight-strip marked">
          <Profile
            points={points}
            from={0}
            to={seconds}
            top={Math.max(...points.map((p) => p.alt))}
          />
          {v.phases
            .filter((k) => k.seg === seg)
            .map((k) => (
              <span
                key={k.t0}
                className="phase fits"
                style={{ left: x(k.t0), width: x(k.t1 - k.t0) }}
              >
                {k.phase}
              </span>
            ))}
          {shown.map((m) => (
            <span
              key={m.id}
              className={m.kind === 'mark' || m.must ? 'flag' : 'spot'}
              style={{ left: x(m.t0) }}
            />
          ))}
          <span className="needle" style={{ left: x(at) }} />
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
            onKeyDown={(e) => {
              const by = STEPS[e.key];
              if (by === undefined) return;
              e.preventDefault();
              go(at + (e.shiftKey ? 6 * by : by));
            }}
          />
        </div>
      )}
    </>
  );
}

const GRADE = {
  good: { look: 'ok', sign: '✓', word: 'Good' },
  fair: { look: 'warn', sign: '–', word: 'Fair' },
  poor: { look: 'bad', sign: '!', word: 'Poor' },
} as const;

/** One take of several, with a sign when it is not as good as it could be. */
export function TakeName({ t }: { t: TakeInfo }) {
  const grade = t.health && t.health.verdict !== 'good' ? GRADE[t.health.verdict] : null;
  return (
    <span className="row">
      <span>
        {t.seg} <span className="time">{clock(t.seconds)}</span>
      </span>
      {grade && (
        <span className={`sign ${grade.look}`} role="img" aria-label={grade.word}>
          {grade.sign}
        </span>
      )}
    </span>
  );
}

/** Whether a take is good, and how to make another. */
export function Quality({
  v,
  take,
  children,
}: {
  v: FlightView;
  take: TakeInfo;
  children: ReactNode;
}) {
  const grade = take.health ? GRADE[take.health.verdict] : null;
  return (
    <div className="row log-quality">
      <div className="row grow">
        {grade && (
          <span className={`sign ${grade.look}`} aria-hidden="true">
            {grade.sign}
          </span>
        )}
        <p className="grow">
          {grade && <strong>{grade.word}. </strong>}
          {take.health?.text ??
            (take.ready || v.origin
              ? 'Not recorded here, so its quality is not measured.'
              : 'Its quality is measured when the footage is prepared.')}
        </p>
      </div>
      {children}
    </div>
  );
}
