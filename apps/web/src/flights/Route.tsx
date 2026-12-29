import { Link } from 'react-router';
import {
  isVideo,
  nextStep,
  postedOf,
  STEPS,
  stepOf,
  type Branch,
  type FlightProgress,
  type FlightSummary,
  type JobKind,
  type Step,
  type StepState,
} from '@flight-studio/core';
import { isOn, useAppState, useProgress } from '../shared/api';
import { day } from '../shared/format';
import { errorText } from '../shared/ui';

type Mark = StepState | 'now';
const NAME: Record<Step, string> = { cut: 'Cut', video: 'Video', kit: 'Kit', posted: 'Posted' };
const SAYS: Record<Mark, string> = {
  done: 'done',
  now: 'being made',
  old: 'out of date',
  todo: 'to do',
};
/** Work that belongs to one video for sure. What can be for several is said beside the flight's name. */
const MAKES: Partial<Record<JobKind, { kind: Branch['kind']; step: Step }>> = {
  cut: { kind: 'film', step: 'cut' },
  render: { kind: 'film', step: 'video' },
  highlight: { kind: 'highlight', step: 'cut' },
};

const Dot = ({ mark }: { mark: Mark }) => (
  <span className={`route-mark ${mark === 'now' ? 'half' : mark}`} aria-hidden="true">
    {mark === 'old' && '!'}
  </span>
);

export const Legend = () => (
  <ul className="route-legend" aria-label="What the marks mean">
    {(['done', 'now', 'old', 'todo'] as const).map((m) => (
      <li key={m}>
        <Dot mark={m} />
        {SAYS[m].charAt(0).toUpperCase() + SAYS[m].slice(1)}
      </li>
    ))}
  </ul>
);

/** The names of the steps, once over all that stands under them. A branch says them itself to who can't see this. */
export const RouteHead = ({ flights = false }: { flights?: boolean }) => (
  <div className={`route-head quiet ${flights ? 'route-flight' : ''}`} aria-hidden="true">
    {flights && <span />}
    <div className="route">
      <span className="route-trunk">Footage</span>
      <div className="route-line">
        <span />
        {STEPS.map((s) => (
          <span key={s}>{NAME[s]}</span>
        ))}
      </div>
    </div>
  </div>
);

/** One flight: its footage, and a branch for each video that is made of it (ADR 0028). */
export function Route({
  f,
  near = true,
}: {
  f: Pick<FlightSummary, 'id' | 'stage'>;
  /** Whether it is in sight, or soon will be: before that, the server is not asked. */
  near?: boolean;
}) {
  const { data, error } = useProgress(f.id, near);
  const jobs = useAppState().data?.jobs ?? [];
  const running = jobs.filter((j) => j.flight === f.id && isOn(j)).map((j) => j.kind);
  const to = `/flight/${encodeURIComponent(f.id)}`;
  const footage: Mark =
    running.includes('prepare') || running.includes('import')
      ? 'now'
      : f.stage === 'empty' || f.stage === 'recorded'
        ? 'todo'
        : 'done';
  if (!data)
    return (
      <p className="quiet" role={error ? 'alert' : undefined}>
        {error ? `Its videos could not be read. ${errorText(error)}` : 'Reading its videos'}
      </p>
    );
  const trunk = (
    <span className="route-trunk">
      <Dot mark={footage} />
      <span className="only-spoken">Footage {SAYS[footage]}</span>
    </span>
  );
  // Without a cut there is only one way on.
  const early = data.branches.every((b) => b.steps.cut === 'todo');
  const { posted, of } = postedOf(data);
  const list = (
    <div className="route">
      {trunk}
      <ul>
        {data.branches.map((b) => (
          <Line
            key={b.of}
            b={b}
            all={data}
            to={to}
            now={running.map((k) => MAKES[k]).find((m) => m?.kind === b.kind)?.step ?? null}
            waits={
              footage === 'done' ? '' : footage === 'now' ? 'Preparing' : 'Prepare the footage'
            }
          />
        ))}
        {!early &&
          data.without.map((x) => (
            <li key={x} className="route-line none">
              <span className="route-video">{x === 'highlight' ? 'Highlight' : 'Shorts'}</span>
              <span className="route-next">
                <Link to={`${to}/shorts${x === 'highlight' ? '?part=highlight' : ''}`}>
                  Not started
                </Link>
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
  if (posted < of) return list;
  const ideas = data.branches.filter((b) => !isVideo(b)).length;
  return (
    <details className="route-all">
      <summary>
        <span className="sign" aria-hidden="true">
          ✓
        </span>
        {of === 1 ? 'The film is posted' : `${posted} of ${of} videos posted`}
        {ideas > 0 && (
          <span className="quiet">
            {ideas === 1 ? '1 without a video' : `${ideas} without a video`}
          </span>
        )}
      </summary>
      {list}
    </details>
  );
}

function Line({
  b,
  all,
  to,
  now,
  waits,
}: {
  b: Branch;
  all: FlightProgress;
  to: string;
  /** The step that is at work. */
  now: Step | null;
  /** What has to happen to the footage first. */
  waits: string;
}) {
  const next = nextStep(b, all);
  const at = now ?? stepOf(b);
  const mark = (s: Step): Mark => (s === now ? 'now' : b.steps[s]);
  const first = b.steps.cut === 'todo' && !now ? waits : '';
  return (
    <li className="route-line">
      <span className="route-video">
        {b.name} {b.title && <span className="quiet">{b.title}</span>}
      </span>
      {STEPS.map((s) => (
        <span
          key={s}
          className={`route-step ${at !== null && STEPS.indexOf(s) > STEPS.indexOf(at) ? 'far' : ''}`}
        >
          <Dot mark={mark(s)} />
          <span className="only-spoken">
            {NAME[s]} {SAYS[mark(s)]},
          </span>
        </span>
      ))}
      <span className="route-next">
        {now ? (
          'At work'
        ) : next ? (
          <Link to={`${to}${next.page}`}>{first || next.text}</Link>
        ) : (
          b.posted && (
            <span className="quiet">
              {b.posted.link ? (
                <a href={b.posted.link} target="_blank" rel="noreferrer">
                  {day(b.posted.at)}
                </a>
              ) : (
                day(b.posted.at)
              )}
            </span>
          )
        )}
      </span>
    </li>
  );
}
