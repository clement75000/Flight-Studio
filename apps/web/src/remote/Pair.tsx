import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { post, queries } from '../shared/api';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** What a device that is not paired yet sees, whatever the address. */
export function Pair() {
  const [code, setCode] = useState('');
  const pair = useMutation({
    mutationFn: () => post('/api/pair', { code }),
    onSuccess: () => queries.invalidateQueries(),
  });
  return (
    <div className="app">
      <main className="page narrow">
        <h1>Pair this device</h1>
        <p>In Flight-Studio on your PC, open Settings and press “Show a code”.</p>
        <form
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
              maxLength={6}
              required
              autoComplete="off"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
              }}
            />
          </Field>
          {pair.error && <Trouble>{errorText(pair.error)}</Trouble>}
          <Key big look="main" type="submit" disabled={pair.isPending}>
            Pair
          </Key>
        </form>
      </main>
    </div>
  );
}
