import { useState, type CSSProperties } from 'react';
import type { UsageReport } from '@flight-studio/core';
import { Panel } from '../shared/ui';
import { marks, named } from './scale';
import { MEASURES, type Measure } from './slice';
import {
  amount,
  barMark,
  barName,
  BEFORE,
  count,
  inWords,
  markName,
  MEASURE,
  money,
  PERIOD,
  versus,
} from './words';

const STEP = { hour: 'Hour', day: 'Day', month: 'Month' } as const;

/** The three figures of a time, and the one that is chosen over that time. */
export function Chart({
  data,
  by,
  onBy,
}: {
  data: UsageReport;
  by: Measure;
  onBy: (by: Measure) => void;
}) {
  const { total, before, period } = data;
  return (
    <Panel icon="bars" title={PERIOD[period]} className="usage-chart">
      <div className="measures" role="group" aria-label="Show in the chart">
        {MEASURES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={m === by}
            onClick={() => {
              onBy(m);
            }}
          >
            <span className="quiet">{MEASURE[m]}</span>
            <strong>{amount(m, total[m])}</strong>
            {before && <span>{versus(total[m], before.total[m])}</span>}
          </button>
        ))}
      </div>
      {period !== 'all' && (
        <p className="quiet legend">
          {before ? 'Compared with' : 'Nothing was asked'}
          {period !== 'today' && !before && ' in'}
          {before && <i className="was" aria-hidden="true" />} {BEFORE[period]}
        </p>
      )}
      {data.bars.length > 1 && <Bars data={data} by={by} />}
    </Panel>
  );
}

/** Pointing, touching or the arrow keys read one bar out; the table has them all. */
function Bars({ data: { bars, before, step, period }, by }: { data: UsageReport; by: Measure }) {
  const [picked, setPicked] = useState<number | null>(null);
  // First the newest one with something to tell; the same when the picked one is not in this time.
  const used = bars.findLastIndex((b) => b.requests > 0);
  const there = bars.findIndex((b) => b.at === picked);
  const at = there >= 0 ? there : used < 0 ? bars.length - 1 : used;
  const bar = bars[at];
  if (!bar) return null;
  const was = (i: number) => before?.bars[i]?.[by] ?? 0;
  const axis = marks(Math.max(...bars.map((b, i) => Math.max(b[by], was(i)))), by !== 'cost');
  const top = axis.at(-1) ?? 1;
  const high = (n: number) => `${(n / top) * 100}%`;
  const pick = (i: number) => {
    setPicked(bars[Math.max(0, Math.min(bars.length - 1, i))]?.at ?? null);
  };
  const said = `${inWords(bar)}${before ? `. Before: ${amount(by, was(at))}` : ''}`;
  return (
    <>
      <p className="read-out">
        <strong>{barName(bar, step)}</strong>
        <span className="time">{said}</span>
      </p>
      <div className="bar-chart" style={{ '--n': bars.length } as CSSProperties}>
        <div className="scale quiet time" aria-hidden="true">
          {axis.map((n) => (
            <span key={n}>{markName(by, n, axis[1] ?? 1)}</span>
          ))}
        </div>
        <div className="plot">
          {axis.map((n) => (
            <hr key={n} aria-hidden="true" style={{ insetBlockEnd: high(n) }} />
          ))}
          <div className="columns" aria-hidden="true">
            {bars.map((b, i) => (
              <span key={i} className={i === at ? 'on' : ''}>
                <i className={b[by] > 0 ? 'some' : ''} style={{ height: high(b[by]) }} />
                {was(i) > 0 && <i className="was" style={{ insetBlockEnd: high(was(i)) }} />}
              </span>
            ))}
          </div>
          <input
            type="range"
            aria-label={`Choose ${step === 'hour' ? 'an hour' : `a ${step}`}`}
            aria-valuetext={`${barName(bar, step)}: ${said}`}
            min={0}
            max={bars.length - 1}
            value={at}
            onChange={(e) => {
              pick(Number(e.target.value));
            }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              pick(Math.floor(((e.clientX - r.left) / r.width) * bars.length));
            }}
          />
        </div>
        <div className="when quiet time" aria-hidden="true">
          {named(bars.length, step).map((i) => {
            const b = bars[i];
            return (
              b && (
                <span
                  key={i}
                  // The last of many ends with its column: on a phone there is no room beside it.
                  {...(bars.length > 7 && i === bars.length - 1
                    ? { className: 'last' }
                    : { style: { insetInlineStart: `${((i + 0.5) / bars.length) * 100}%` } })}
                >
                  {barMark(b, step, bars.length)}
                </span>
              )
            );
          })}
        </div>
      </div>
      <details>
        <summary>Show as a table</summary>
        <table className="numbers">
          <thead>
            <tr>
              <th>{STEP[step]}</th>
              <th>Requests</th>
              <th>Tokens</th>
              <th>Cost</th>
              {before && <th>Before</th>}
            </tr>
          </thead>
          <tbody>
            {bars
              .map((b, i) => (
                <tr key={b.at}>
                  <td>{barName(b, step)}</td>
                  <td className="time">{count(b.requests)}</td>
                  <td className="time">{count(b.tokens)}</td>
                  <td className="time">{money(b.cost)}</td>
                  {before && <td className="time">{amount(by, was(i))}</td>}
                </tr>
              ))
              .reverse()}
          </tbody>
        </table>
        {before && (
          <p className="quiet">
            Before: {MEASURE[by].toLowerCase()} in {BEFORE[period]}.
          </p>
        )}
      </details>
    </>
  );
}
