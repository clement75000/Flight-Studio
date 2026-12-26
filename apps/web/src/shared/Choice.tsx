import type { ReactNode } from 'react';

/** One of a few, each with a line of words. */
export function Choice<T extends string>({
  legend,
  name,
  options,
  value,
  choose,
  className = '',
}: {
  legend: ReactNode;
  name: string;
  options: readonly { id: T; name: string; text: string }[];
  value: T | undefined;
  choose: (id: T) => void;
  className?: string;
}) {
  return (
    <fieldset className={`modes ${className}`}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.id} className={value === o.id ? 'on' : ''}>
          <input
            type="radio"
            name={name}
            checked={value === o.id}
            onChange={() => {
              choose(o.id);
            }}
          />
          <span>
            <strong>{o.name}</strong>
            <span className="quiet">{o.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
