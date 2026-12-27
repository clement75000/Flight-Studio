import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { BinState, DeletePlan, FlightSize } from '@flight-studio/core';
import { call, flightUrl, keys, post, queries } from '../shared/api';
import { dollars } from '../shared/format';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { useInView } from './in-view';
import { some, space } from './words';

const WORD = 'delete';
const BIN: Record<BinState, string> = {
  ready:
    'It goes to the Recycle Bin, where you can restore it. The space is free once you empty the bin.',
  small:
    'It is too big for the Recycle Bin of this disk, so it is deleted for good. You can make the bin larger in its Properties in Windows.',
  off: 'This disk has no Recycle Bin, or it is turned off, so it is deleted for good.',
  unknown: 'Windows didn’t say whether its Recycle Bin can keep it, so it is deleted for good.',
};

export function DeleteFlight({
  f,
  close,
  say,
}: {
  f: FlightSize;
  close: () => void;
  say: (text: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const plan = useQuery({
    queryKey: [...keys.storage, f.id, 'delete'],
    queryFn: () => call<DeletePlan>('GET', `${flightUrl(f.id)}/delete`),
    gcTime: 0,
    staleTime: 0,
  });
  const p = plan.data;
  const box = useInView(p !== undefined || plan.isError);
  const only = (p?.onlyHere.length ?? 0) > 0;
  const forGood = p !== undefined && p.bin !== 'ready';
  const remove = useMutation({
    mutationFn: () =>
      post<{ kept: boolean }>(`${flightUrl(f.id)}/delete`, { onlyCopy: only, forGood }),
    onSuccess: ({ kept }) => {
      close();
      say(
        kept
          ? `${f.title} is in the Recycle Bin. Empty the bin to get the space back.`
          : `${f.title} is deleted.`,
      );
    },
    onSettled: () => queries.invalidateQueries(),
  });
  // Typed when it can't be undone, or when no other copy is known.
  const ask = only || forGood;
  const sure = !ask || typed.trim().toLowerCase() === WORD;
  return (
    <section ref={box} className="storage-ask stack" aria-label={`Delete ${f.title}`}>
      {plan.error && <Trouble>{errorText(plan.error)}</Trouble>}
      {!p && !plan.error && <p role="status">Looking for other copies of the recording.</p>}
      {p?.refused && <Trouble>{p.refused}</Trouble>}
      {p && !p.refused && (
        <form
          className="two"
          onSubmit={(e) => {
            e.preventDefault();
            if (sure) remove.mutate();
          }}
        >
          <div className="stack">
            {only ? (
              <Trouble>
                <strong>This is the only copy of the recording.</strong>
                <p>
                  {p.origin
                    ? `It was opened from ${p.origin}, but the original is not there any more, or is not the same: ${some(p.onlyHere)}.`
                    : 'It was recorded here, and no other copy is known.'}
                </p>
              </Trouble>
            ) : p.recordings ? (
              <p>
                The original recording stays where it was opened from:{' '}
                <span className="wrap">{p.origin}</span>
              </p>
            ) : (
              <p>This flight holds no recording.</p>
            )}
            <p>
              The whole folder is deleted: {space(p.bytes)}, with the cut, your notes, the chats,
              the film and the publish kit.
              {p.shared > 0 &&
                ` Another ${space(p.shared)} is shared with the original and gives no space back.`}
              {p.cost > 0 &&
                ` What Claude used for it, ${dollars(p.cost)}, no longer counts on the Usage page.`}
            </p>
          </div>
          <div className="stack">
            <p>{BIN[p.bin]}</p>
            {ask && (
              <Field label={`Type “${WORD}” to go on`}>
                <input
                  value={typed}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setTyped(e.target.value);
                  }}
                />
              </Field>
            )}
            {remove.error && <Trouble>{errorText(remove.error)}</Trouble>}
            <div className="row">
              <Key
                type="submit"
                icon="trash"
                look="main"
                disabled={!sure || remove.isPending || plan.isFetching}
              >
                {remove.isPending
                  ? 'Deleting'
                  : forGood
                    ? 'Delete for good'
                    : 'Move to the Recycle Bin'}
              </Key>
              <Key onClick={close}>Keep the flight</Key>
            </div>
          </div>
        </form>
      )}
      {(Boolean(p?.refused) || plan.error) && <Key onClick={close}>Close</Key>}
    </section>
  );
}
