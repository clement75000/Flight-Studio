import { useState } from 'react';

/** A line of words, kept when the field is left. */
export function TextField({
  label,
  value,
  max,
  long = false,
  needed = false,
  set,
}: {
  label: string;
  value: string;
  max: number;
  long?: boolean;
  /** Left empty, it goes back to what it was. */
  needed?: boolean;
  set: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const [was, setWas] = useState(value);
  if (was !== value) {
    setWas(value);
    setText(value);
  }
  const props = {
    value: text,
    maxLength: max,
    onChange: (e: { target: { value: string } }) => {
      setText(e.target.value);
    },
    onBlur: () => {
      const next = text.trim();
      if (needed && !next) setText(value);
      else if (next !== value) set(next);
    },
  };
  return (
    <label className="field">
      <span>{label}</span>
      {long ? <textarea rows={3} {...props} /> : <input {...props} />}
    </label>
  );
}
