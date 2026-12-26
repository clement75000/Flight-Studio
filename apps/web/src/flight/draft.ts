import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { call, flightUrl, keys, queries } from '../shared/api';

export interface Draft<T> {
  /** With the user's last changes, saved or not. */
  readonly value: T;
  readonly change: (to: Partial<T>) => void;
  readonly error: Error | null;
}
/** Saves after each change. What could not be saved stays on screen, and goes along with the next change. */
export function useDraft<T extends object>(
  id: string,
  what: 'narration' | 'effects' | 'shorts' | 'highlight',
  saved: T,
): Draft<T> {
  const [mine, setMine] = useState<T | null>(null);
  const save = useMutation({
    scope: { id: `${what}-${id}` },
    // The page may be closed right after a change: the browser still sends it.
    mutationFn: (value: T) => call('PUT', `${flightUrl(id)}/${what}`, value, true),
    onSuccess: async (_, value) => {
      await queries.invalidateQueries({ queryKey: keys.flight(id) });
      setMine((now) => (now === value ? null : now));
    },
  });
  return {
    value: mine ?? saved,
    error: save.error,
    change: (to) => {
      const value = { ...(mine ?? saved), ...to };
      setMine(value);
      save.mutate(value);
    },
  };
}
