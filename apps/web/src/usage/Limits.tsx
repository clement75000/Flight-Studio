import { Link } from 'react-router';
import type { UsageReport } from '@flight-studio/core';
import { useAppState, useNow } from '../shared/api';
import { Panel } from '../shared/ui';
import { Icon } from '../shared/Icon';
import { inOrder, limitName, limitText, moment, money, pace } from './words';

export function Limits({ limits, month }: Pick<UsageReport, 'limits' | 'month'>) {
  return (
    <div className="two level">
      <Panel icon="gauge" title="Your plan’s limits">
        {limits.length === 0 ? (
          <p>
            Not known yet. Claude Code tells them only during a request, and only when it is signed
            in with a Claude subscription.
          </p>
        ) : (
          <Plan limits={limits} />
        )}
      </Panel>
      <Own month={month} />
    </div>
  );
}

const MINUTE = 60_000;
/** How full each limit is; those of which that is not known are told in a line under them. */
function Plan({ limits }: Pick<UsageReport, 'limits'>) {
  const now = useNow();
  const list = inOrder(limits).map((l) => ({
    ...l,
    ...limitText(l, now),
    name: limitName(l.kind),
  }));
  const meters = list.filter((l) => l.used !== null);
  const rest = list.filter((l) => l.used === null);
  const seen = Math.max(...limits.map((l) => l.at));
  const older = (at: number) =>
    seen - at > MINUTE && <span className="quiet">Last seen {moment(at)}</span>;
  return (
    <>
      {meters.length > 0 && (
        <ul className="limits">
          {meters.map((l) => (
            <li key={l.kind}>
              <div className="limit-head">
                <h3>{l.name}</h3>
                <strong className="time">{l.full}</strong>
              </div>
              <progress aria-label={l.name} value={Math.min(1, l.used ?? 0)} />
              <p>{l.text}</p>
              {older(l.at)}
            </li>
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <dl className="own">
          {rest.map((l) => (
            <div key={l.kind}>
              <dt>{l.name}</dt>
              <dd>
                {l.text} {older(l.at)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="quiet">
        Last seen {moment(seen)}, during a request made here. What you use elsewhere counts too, and
        shows after the next request.
      </p>
    </>
  );
}

function Own({ month }: Pick<UsageReport, 'month'>) {
  const cap = useAppState().data?.settings.cap ?? null;
  const ends = pace(month.cost, useNow());
  return (
    <Panel icon="gauge" title="Your own limits">
      <dl className="own">
        <div>
          <dt>Most one request may cost</dt>
          <dd>{cap === null ? 'No limit' : money(cap)}</dd>
        </div>
        <div>
          <dt>This calendar month</dt>
          <dd>
            {money(month.cost)}
            {month.warnAt !== null && ` of ${money(month.warnAt)}`}
          </dd>
        </div>
      </dl>
      {month.warnAt !== null && (
        <progress
          className="meter"
          aria-label="This calendar month"
          value={Math.min(1, month.cost / month.warnAt)}
        />
      )}
      {ends !== null && (
        <p>At this pace the month comes to about {money(ends)}, an estimate at API prices.</p>
      )}
      <Link className="key" to="/settings#spending">
        <Icon name="settings" />
        Change in Settings
      </Link>
    </Panel>
  );
}
