import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { cameraOf, FORMAT, shapeOf, type Cut, type FlightView } from '@flight-studio/core';
import { keys, post, queries } from '../shared/api';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** Makes a format of a film the user likes: its shape in words, for them to finish. */
export function KeepFormat({ v, cut }: { v: FlightView; cut: Cut }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const keep = useMutation({
    mutationFn: (f: { name: string; text: string }) => post<{ id: string }>('/api/formats', f),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.state });
      setOpen(false);
      setName('');
    },
  });
  if (!open)
    return (
      <div className="stack">
        {keep.isSuccess && (
          <p role="status">
            {keep.variables.name} is kept. You can choose it for your next flight, or change it
            under <Link to="/settings#formats">Settings</Link>.
          </p>
        )}
        <Key
          look="quiet"
          className="flush"
          onClick={() => {
            setText(shapeOf(cut, cameraOf(v.takes)));
            keep.reset();
            setOpen(true);
          }}
        >
          Keep as a format
        </Key>
      </div>
    );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        keep.mutate({ name: name.trim(), text });
      }}
    >
      <Field label="Name of the format">
        <input
          required
          maxLength={FORMAT.name}
          value={name}
          placeholder="Island approach"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </Field>
      <Field
        label="What such a film is like"
        hint="This is the shape of your cut. Add what makes it yours, such as how it opens."
      >
        <textarea
          required
          rows={7}
          maxLength={FORMAT.text}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </Field>
      {keep.error && <Trouble>{errorText(keep.error)}</Trouble>}
      <div className="row">
        <Key icon="check" type="submit" disabled={keep.isPending}>
          Keep the format
        </Key>
        <Key
          look="quiet"
          onClick={() => {
            setOpen(false);
          }}
        >
          Cancel
        </Key>
      </div>
    </form>
  );
}
