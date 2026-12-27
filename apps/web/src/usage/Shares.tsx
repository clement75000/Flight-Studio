import { useState } from 'react';
import type { UsageGroup, UsageTotal } from '@flight-studio/core';
import type { IconName } from '../shared/Icon';
import { Key, Panel } from '../shared/ui';
import type { Measure } from './slice';
import { amount, count, money, percent, requests, short } from './words';

/** A name, its number and its part of the whole, over a bar as long as that part. */
const Share = ({
  name,
  text,
  part,
  of,
}: {
  name: string;
  text: string;
  part: number;
  of: number;
}) => (
  <>
    <span className="share-name">{name}</span>
    <span className="time">{text}</span>
    <span className="time quiet">{percent(part, of)}</span>
    <span className="share-bar" aria-hidden="true">
      <i style={{ width: `${of > 0 ? (part / of) * 100 : 0}%` }} />
    </span>
  </>
);

const FEW = 6;
/** Where it went, one way of looking at it. Pressing one shows the page for that one alone; again, for all. */
export function Breakdown({
  title,
  icon,
  rows,
  by,
  chosen,
  onChoose,
}: {
  title: string;
  icon: IconName;
  rows: readonly UsageGroup[];
  by: Measure;
  chosen: string | undefined;
  onChoose: (key: string | undefined) => void;
}) {
  const [whole, setWhole] = useState(false);
  const list = [...rows].sort((a, b) => b[by] - a[by]);
  const of = list.reduce((a, r) => a + r[by], 0);
  // The chosen one is never among those left out.
  const shown = list.filter((r, i) => whole || i < FEW || r.key === chosen);
  return (
    <Panel icon={icon} title={title}>
      <ul className="shares">
        {shown.map((g) => (
          <li key={g.key}>
            <button
              type="button"
              className="share"
              aria-pressed={g.key === chosen}
              title={`${g.name}: ${money(g.cost)}, ${short(g.tokens)} tokens, ${requests(g.requests)}`}
              onClick={() => {
                onChoose(g.key === chosen ? undefined : g.key);
              }}
            >
              <Share name={g.name} text={amount(by, g[by])} part={g[by]} of={of} />
            </button>
          </li>
        ))}
      </ul>
      {list.length > FEW && (
        <Key
          onClick={() => {
            setWhole(!whole);
          }}
        >
          {whole ? 'Show fewer' : `Show all ${list.length}`}
        </Key>
      )}
    </Panel>
  );
}

/** What a request takes, and what its tokens were. */
export function Tokens({ total: t }: { total: UsageTotal }) {
  const { split } = t;
  const sent = split.in + split.read + split.write;
  return (
    <Panel icon="gauge" title="Each request, on average">
      <dl className="figures">
        <div>
          <dt>Cost</dt>
          <dd>{money(t.cost / t.requests)}</dd>
        </div>
        <div>
          <dt>Tokens</dt>
          <dd>{short(t.tokens / t.requests)}</dd>
        </div>
      </dl>
      <h3>Tokens by sort</h3>
      <ul className="shares" aria-label="Tokens by sort">
        {(
          [
            ['Input', split.in],
            ['Output', split.out],
            ['Cache read', split.read],
            ['Cache write', split.write],
            ...(t.unsplit > 0 ? [['Not split', t.unsplit] as const] : []),
          ] as const
        ).map(([name, n]) => (
          <li key={name} className="share">
            <Share name={name} text={count(n)} part={n} of={t.tokens} />
          </li>
        ))}
      </ul>
      {sent > 0 && (
        <p>
          {percent(split.read, sent)} of what Claude was sent came from the cache, which costs less
          than sending it again.
        </p>
      )}
      {t.unsplit > 0 && (
        <p className="quiet">
          Not split: older requests, for which only the total was written down.
        </p>
      )}
    </Panel>
  );
}
