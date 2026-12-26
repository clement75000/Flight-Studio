import { Link } from 'react-router';
import type { UsageReport } from '@flight-studio/core';
import { useAppState, useNow } from '../shared/api';
import { Panel } from '../shared/ui';
import { inOrder, limitName, limitText, moment, money } from './words';

export function Limits({ limits, month }: Pick<UsageReport, 'limits' | 'month'>) {
  const now = useNow();
  const cap = useAppState().data?.settings.cap ?? null;
  return (
    <div className="two aside">
      <Panel title="Your plan’s limits">
        {limits.length === 0 ? (
          <p>
            Not known yet. Claude Code tells them only during a request, and only when it is signed
            in with a Claude subscription.
          </p>
        ) : (
          <>
            <ul className="limits">
              {inOrder(limits).map((l) => {
                const { used, text } = limitText(l, now);
                return (
                  <li key={l.kind}>
                    <h3>{limitName(l.kind)}</h3>
                    {used !== null && (
                      <progress aria-label={limitName(l.kind)} value={Math.min(1, used)} />
                    )}
                    <p>{text}</p>
                    <p className="quiet">Last seen {moment(l.at)}</p>
                  </li>
                );
              })}
            </ul>
            <p className="quiet">
              Seen during requests made here. What you use elsewhere counts too, and shows after the
              next request.
            </p>
          </>
        )}
      </Panel>
      <Panel title="Your own limits">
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
        <Link className="key" to="/settings">
          Change in Settings
        </Link>
      </Panel>
    </div>
  );
}
