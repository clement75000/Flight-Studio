import { useQuery } from '@tanstack/react-query';
import type { StorageView } from '@flight-studio/core';
import { call, keys, useAppState } from '../shared/api';

/** Asked for only once there is a flights folder to measure. */
export function useStorage() {
  const library = useAppState().data?.settings.library;
  return useQuery({
    queryKey: keys.storage,
    queryFn: () => call<StorageView>('GET', '/api/storage'),
    enabled: Boolean(library),
  });
}
