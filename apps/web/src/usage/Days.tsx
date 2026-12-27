import { useState, type CSSProperties } from 'react';
import type { UsageReport } from '@flight-studio/core';
import { Panel } from '../shared/ui';
import { barName, count, inWords, money } from './words';

/** The cost of each day. Pointing, touching or the arrow keys read one day out; the table has them all. */
export function Days({ bars, step }: Pick<UsageReport, 'bars' | 'step'>) {
  const [picked, setPicked] = useState<number | null>(null);
  // First the newest one with something to tell.
  const used = bars.findLastIndex((b) => b.requests > 0);
  const at = Math.min(picked ?? (used < 0 ? bars.length - 1 : used), bars.length - 1);
  const bar = bars[at];
  const [first, last] = [bars[0], bars.at(-1)];
  const most = Math.max(...bars.map((b) => b.cost));
  if (!bar || !first || !last) return null;
  const unit = step === 'day' ? 'day' : 'month';
  return (
    <Panel icon="bars" title={`Cost by ${unit}`} className="usage-days">
      <p>
        <strong>{barName(bar, step)}</strong> <span className="time">{inWords(bar)}</span>
      </p>
      <div className="bars" style={{ '--n': bars.length } as CSSProperties}>
        <span className="quiet time">Highest: {money(most)}</span>
        <div className="plot">
          <div className="columns" aria-hidden="true">
            {bars.map((b, i) => (
              <i
                key={b.at}
                className={`${i === at ? 'on' : ''} ${b.cost > 0 ? 'some' : ''}`}
                style={{ height: `${most > 0 ? (b.cost / most) * 100 : 0}%` }}
              />
            ))}
          </div>
          <input
            type="range"
            aria-label={`Choose a ${unit}`}
            aria-valuetext={`${barName(bar, step)}: ${inWords(bar)}`}
            min={0}
            max={bars.length - 1}
            value={at}
            onChange={(e) => {
              setPicked(Number(e.target.value));
            }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const n = Math.floor(((e.clientX - r.left) / r.width) * bars.length);
              setPicked(Math.max(0, Math.min(bars.length - 1, n)));
            }}
          />
        </div>
        <div className="ends quiet">
          <span>{barName(first, step)}</span>
          <span>{barName(last, step)}</span>
        </div>
      </div>
      <details>
        <summary>Show as a table</summary>
        <table className="numbers">
          <thead>
            <tr>
              <th>{step === 'day' ? 'Day' : 'Month'}</th>
              <th>Requests</th>
              <th>Tokens</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {bars.toReversed().map((b) => (
              <tr key={b.at}>
                <td>{barName(b, step)}</td>
                <td className="time">{count(b.requests)}</td>
                <td className="time">{count(b.tokens)}</td>
                <td className="time">{money(b.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}
