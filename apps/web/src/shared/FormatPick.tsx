import { Link } from 'react-router';
import type { Format } from '@flight-studio/core';
import { useAppState } from './api';
import { Field } from './ui';

/** The kind of film this is. One that was removed since stays with the flight that has it. */
export function useFormats(had: Format | null = null): readonly Format[] {
  const all = useAppState().data?.settings.formats ?? [];
  return had && !all.some((f) => f.id === had.id) ? [...all, had] : all;
}

export function FormatPick({
  formats,
  value,
  choose,
}: {
  formats: readonly Format[];
  value: string | null;
  choose: (id: string | null) => void;
}) {
  const now = formats.find((f) => f.id === value);
  if (!formats.length) return null;
  return (
    <div className="stack">
      <Field label="Format (optional)" hint="A kind of film you make again and again.">
        <select
          value={now?.id ?? ''}
          onChange={(e) => {
            choose(e.target.value || null);
          }}
        >
          <option value="">None: Claude finds the form</option>
          {formats.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </Field>
      {now && (
        <details>
          <summary>What {now.name} means</summary>
          <p className="format-words">{now.text}</p>
          <Link to="/settings#formats">Change your formats</Link>
        </details>
      )}
    </div>
  );
}
