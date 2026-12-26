import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { post, queries } from '../shared/api';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** What a device that is not paired yet sees, whatever the address. */
export function Pair() {
  const [code, setCode] = useState('');
  const box = useRef<HTMLFormElement>(null);
  const pair = useMutation({
    mutationFn: () => post('/api/pair', { code }),
    onSuccess: () => queries.invalidateQueries(),
    // The next try starts by typing over this one.
    onError: () => box.current?.querySelector('input')?.select(),
  });
  return (
    <div className="app">
      <header className="bar">
        <span className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" />
          Flight-Studio
        </span>
      </header>
      <main className="page narrow">
        <h1>Pair this device with Flight-Studio</h1>
        <p>On your PC, open Settings and press “Show a code” under Remote access.</p>
        <form
          ref={box}
          onSubmit={(e) => {
            e.preventDefault();
            pair.mutate();
          }}
        >
          <Field label="6-digit code">
            <input
              className="code"
              inputMode="numeric"
              pattern="\d{6}"
              title="The six digits on your PC"
              required
              autoComplete="off"
              aria-invalid={pair.isError}
              value={code}
              onChange={(e) => {
                // It may be typed or pasted with a space in the middle.
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
            />
          </Field>
          {pair.error && <Trouble>{errorText(pair.error)}</Trouble>}
          <Key big look="main" type="submit" disabled={pair.isPending}>
            Pair
          </Key>
        </form>
        <p className="quiet">
          This device can then use the whole app, until you remove it in Settings on your PC. Pair
          only devices of your own, on a network you trust.
        </p>
      </main>
    </div>
  );
}
