import { useQuery } from '@tanstack/react-query';
import type { OpeningRoom as Room } from '@flight-studio/core';
import { keys, post } from '../shared/api';
import { errorText, Trouble } from '../shared/ui';
import { space } from './words';

/** Before footage is opened: whether it is copied, and what editing it will take. */
export function OpeningRoom({
  path,
  takes,
  cut,
}: {
  path: string;
  takes: readonly string[];
  /** Its cut comes too, with the opening, ending and pictures that needs. */
  cut: boolean;
}) {
  const { data: r, error } = useQuery({
    queryKey: [...keys.storage, 'opening', path, takes, cut],
    queryFn: () => post<Room>('/api/storage/opening', { path, takes, cut }),
    enabled: takes.length > 0,
    placeholderData: (old) => old,
    retry: false,
  });
  if (!takes.length) return null;
  if (error)
    return (
      <Trouble>
        <strong>The room it needs is not known.</strong>
        <p>{errorText(error)}</p>
      </Trouble>
    );
  if (!r) return <p role="status">Looking whether it fits on the disk.</p>;
  const left = r.free === null ? '' : ` ${space(r.free)} are free on ${r.disk}.`;
  const words = (
    <>
      <p>
        {r.copy
          ? `This footage is on another disk, so ${space(r.copy)} are copied to ${r.disk}.`
          : 'The footage takes no extra space: it is on the same disk as your flights.'}{' '}
        Preparing it for editing takes about {space(r.editing)}
        {r.copy ? ' more' : ''}.{left}
      </p>
      {r.copy > 0 && r.from !== r.disk && (
        <p>
          With a Flights folder on {r.from}, nothing would be copied. You can choose one under
          Settings. The flights you have now stay in their folder, and are listed again when you
          choose it again.
        </p>
      )}
    </>
  );
  if (r.state === 'ok') return <div className="stack">{words}</div>;
  return (
    <Trouble>
      <strong>{r.state === 'no' ? 'This can’t fit on the disk.' : 'Space is tight.'}</strong>
      {words}
      <p>
        {r.state === 'no'
          ? 'Free up space first, or bring fewer takes.'
          : 'It may fit, with little left for a film or the next recording.'}
      </p>
    </Trouble>
  );
}
