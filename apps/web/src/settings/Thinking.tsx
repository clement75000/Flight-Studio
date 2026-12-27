import {
  CHAT_KINDS,
  EFFORTS,
  MODELS,
  type ChatKind,
  type Thinking as Chosen,
} from '@flight-studio/core';
import { NAMES } from '../chat/names';
import { Field } from '../shared/ui';
import type { PartProps } from './parts';

const OWN = 'Claude Code’s own choice';
const ABOVE = 'As above';
const MODEL: Record<Exclude<Chosen['model'], ''>, string> = {
  opus: 'Opus',
  sonnet: 'Sonnet (costs less)',
  haiku: 'Haiku (costs least)',
  fable: 'Fable (most capable, costs most)',
};
const EFFORT: Record<Exclude<Chosen['effort'], ''>, string> = {
  low: 'Low (quickest, costs least)',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Very high',
  max: 'Highest (slowest, costs most)',
};
/** Where a conversation's name says too little here, or is the name of a setting. */
const OTHER: Partial<Record<ChatKind, string>> = {
  question: 'Questions and replies',
  style: 'Learning how you like it',
};
const nameOf = (k: ChatKind) => OTHER[k] ?? NAMES[k];

function Pick<T extends string>({
  list,
  names,
  none,
  value,
  choose,
  label,
}: {
  list: readonly T[];
  names: Record<Exclude<T, ''>, string>;
  /** What choosing nothing means here. */
  none: string;
  value: T;
  choose: (v: T) => void;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        const v = list.find((x) => x === e.target.value);
        if (v !== undefined) choose(v);
      }}
    >
      {list.map((x) => (
        <option key={x} value={x}>
          {x === '' ? none : names[x as Exclude<T, ''>]}
        </option>
      ))}
    </select>
  );
}

/** Which model Claude uses and how hard it thinks: for everything, and for one kind of work alone. */
export function Thinking({ s, put }: PartProps) {
  const own = CHAT_KINDS.filter((k) => s.work[k]).length;
  const change = (k: ChatKind, to: Partial<Chosen>) => {
    const next: Chosen = { model: '', effort: '', ...s.work[k], ...to };
    const { [k]: _was, ...others } = s.work;
    put('work', next.model || next.effort ? { ...others, [k]: next } : others);
  };
  return (
    <>
      <div className="fields">
        <Field label="Model">
          <Pick
            list={MODELS}
            names={MODEL}
            none={OWN}
            value={s.model}
            choose={(v) => {
              put('model', v);
            }}
          />
        </Field>
        <Field label="Effort" hint="How hard Claude thinks before it answers.">
          <Pick
            list={EFFORTS}
            names={EFFORT}
            none={OWN}
            value={s.effort}
            choose={(v) => {
              put('effort', v);
            }}
          />
        </Field>
      </div>
      <details>
        <summary>Choose for each kind of work{own > 0 && ` (${own} chosen)`}</summary>
        <ul className="work">
          {CHAT_KINDS.map((k) => (
            <li key={k}>
              <strong>{nameOf(k)}</strong>
              <Pick
                label={`Model for ${nameOf(k)}`}
                list={MODELS}
                names={MODEL}
                none={ABOVE}
                value={s.work[k]?.model ?? ''}
                choose={(model) => {
                  change(k, { model });
                }}
              />
              <Pick
                label={`Effort for ${nameOf(k)}`}
                list={EFFORTS}
                names={EFFORT}
                none={ABOVE}
                value={s.work[k]?.effort ?? ''}
                choose={(effort) => {
                  change(k, { effort });
                }}
              />
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
