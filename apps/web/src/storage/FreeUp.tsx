import { useMutation, useQuery } from '@tanstack/react-query';
import { AGAIN as KINDS, type FlightSize, type FreePlan } from '@flight-studio/core';
import { call, flightUrl, keys, post, queries } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { AGAIN, space } from './words';

interface Props {
  f: FlightSize;
  close: () => void;
  say: (text: string) => void;
}
export function FreeUp({ f, close, say }: Props) {
  // Always the files as they are now: what is removed is exactly what is shown.
  const plan = useQuery({
    queryKey: [...keys.storage, f.id, 'free'],
    queryFn: () => call<FreePlan>('GET', `${flightUrl(f.id)}/free`),
    gcTime: 0,
    staleTime: 0,
  });
  const free = useMutation({
    mutationFn: (stamp: string) =>
      post<{ bytes: number; left: number }>(`${flightUrl(f.id)}/free`, { stamp }),
    onSuccess: ({ bytes, left }) => {
      say(
        `${space(bytes)} freed in ${f.title}.${left ? ` ${left} files were in use and are still there.` : ''}`,
      );
      close();
    },
    onSettled: () => queries.invalidateQueries(),
  });
  const p = plan.data;
  return (
    <section className="storage-ask stack" aria-label={`Free up space in ${f.title}`}>
      {plan.error && <Trouble>{errorText(plan.error)}</Trouble>}
      {!p && !plan.error && <p role="status">Looking at the files.</p>}
      {p?.refused && <Trouble>{p.refused}</Trouble>}
      {p && !p.refused && (
        <>
          <p>
            These files are removed for good. The app can make them again from the recording. The
            recording, its log, the cut, your notes, the chats, the film and the publish kit all
            stay.
          </p>
          <ul className="storage-going">
            {KINDS.map((k) => ({ k, files: p.files.filter((x) => x.kind === k) }))
              .filter(({ files }) => files.length)
              .map(({ k, files }) => (
                <li key={k}>
                  <span>{AGAIN[k]}</span>
                  <span className="time">{space(files.reduce((n, x) => n + x.bytes, 0))}</span>
                </li>
              ))}
          </ul>
          <details>
            <summary>Show the {p.files.length} files</summary>
            <ul className="storage-files">
              {p.files.map((x) => (
                <li key={x.path}>
                  <span className="wrap">{x.path}</span>
                  <span className="time">{space(x.bytes)}</span>
                </li>
              ))}
            </ul>
          </details>
          <p>
            Until you make them again, this flight can’t be played or edited here. That takes a few
            minutes, and never starts by itself.
          </p>
        </>
      )}
      {free.error && <Trouble>{errorText(free.error)}</Trouble>}
      <div className="row">
        {p && !p.refused && p.files.length > 0 && (
          <Key
            look="main"
            disabled={free.isPending || plan.isFetching}
            onClick={() => {
              free.mutate(p.stamp);
            }}
          >
            Remove {space(p.bytes)}
          </Key>
        )}
        <Key onClick={close}>Keep them</Key>
      </div>
    </section>
  );
}
