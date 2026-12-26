import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { Narration, NarrationView } from '@flight-studio/core';
import { call, flightUrl, keys, queries } from '../shared/api';

export interface Editing {
  /** With the user's last changes, saved or not. */
  readonly n: NarrationView;
  readonly change: (to: Partial<Narration>) => void;
  readonly error: Error | null;
}
/** Saves the script after each change. What could not be saved stays on screen, and goes along with the next change. */
export function useScript(id: string, saved: NarrationView): Editing {
  const [mine, setMine] = useState<Narration | null>(null);
  const save = useMutation({
    scope: { id: `narration-${id}` },
    // The page may be closed right after a change: the browser still sends it.
    mutationFn: (script: Narration) => call('PUT', `${flightUrl(id)}/narration`, script, true),
    onSuccess: async (_, script) => {
      await queries.invalidateQueries({ queryKey: keys.flight(id) });
      setMine((now) => (now === script ? null : now));
    },
  });
  return {
    n: mine ? { ...saved, script: mine } : saved,
    error: save.error,
    change: (to) => {
      const script = { ...(mine ?? saved.script), ...to };
      setMine(script);
      save.mutate(script);
    },
  };
}
