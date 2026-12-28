import { useMutation } from '@tanstack/react-query';
import { call, flightUrl, keys, queries } from '../shared/api';

/** Moves a file the user added to the Recycle Bin, by its place in `music/`. */
export const useRemoveOwn = (id: string) =>
  useMutation({
    // After a change of the effects that is still being saved: that one may name the file.
    scope: { id: `effects-${id}` },
    mutationFn: (file: string) =>
      call('DELETE', `${flightUrl(id)}/music?file=${encodeURIComponent(file)}`),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.flight(id) }),
  });
