import type { FlightSummary } from '@flight-studio/core';
import { day, minutes } from '../shared/format';
import type { Listed, Next } from './words';

/** Where a flight leads: to what comes next in it. */
export const to = ({ f, n }: Listed) =>
  n.live ? '/record' : `/flight/${encodeURIComponent(f.id)}${n.page}`;
export const filmed = (f: FlightSummary) =>
  `${day(f.at)}${f.seconds > 0 ? `, ${minutes(f.seconds)}` : ''}`;

/** What comes next, and how far the work on it is. */
export const NextWords = ({ n }: { n: Next }) => (
  <>
    <span className={`next ${n.turn}`}>
      {n.turn === 'wrong' && (
        <span className="sign" aria-hidden="true">
          !
        </span>
      )}
      {n.live ? (
        <span className="rec">
          <i aria-hidden="true" />
          {n.text}
        </span>
      ) : (
        <span>{n.text}</span>
      )}
    </span>
    {n.job && (
      <progress
        aria-label={n.text}
        {...(n.job.progress === null ? {} : { value: n.job.progress })}
      />
    )}
  </>
);
