import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { isWebLink, wholeLink, type Posted } from '@flight-studio/core';
import { call, flightUrl, keys, queries } from '../shared/api';
import { day } from '../shared/format';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** Whether this video is posted. Only the user knows: the app never uploads (ADR 0028). */
export function PostedPart({
  id,
  of,
  posted,
  known,
  onPosted,
}: {
  id: string;
  of: string;
  posted: Posted | undefined;
  /** Its address, when the user gave it somewhere else already. */
  known: string;
  onPosted: (link: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const link = typed ?? known;
  const url = `${flightUrl(id)}/posted/${encodeURIComponent(of)}`;
  const save = useMutation({
    mutationFn: (to: string | null) =>
      to === null ? call('DELETE', url) : call('PUT', url, { link: to }),
    onSuccess: async (_, to) => {
      if (to !== null) onPosted(wholeLink(to));
      await queries.invalidateQueries({ queryKey: keys.kit(id) });
    },
  });
  const wrong = save.error && <Trouble>{errorText(save.error)}</Trouble>;
  if (posted)
    return (
      <section className="stack" aria-label="Posted">
        <div className="verdict" role="status">
          <span className="sign" aria-hidden="true">
            ✓
          </span>
          <div className="grow">
            <strong>Posted</strong> <span className="quiet">{day(posted.at)}</span>
            {isWebLink(posted.link) && (
              <p className="wrap">
                <a href={posted.link} target="_blank" rel="noreferrer">
                  {posted.link}
                </a>
              </p>
            )}
          </div>
          <Key
            icon="undo"
            look="quiet"
            disabled={save.isPending}
            onClick={() => {
              // Its address is there again, to be put right.
              setTyped(posted.link);
              save.mutate(null);
            }}
          >
            Not posted after all
          </Key>
        </div>
        {wrong}
      </section>
    );
  return (
    <form
      className="stack"
      aria-label="Mark as posted"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(link);
      }}
    >
      <div className="posted-form">
        <Field label="Its address, once it is posted (optional)">
          <input
            inputMode="url"
            placeholder="https://youtu.be/…"
            autoComplete="off"
            value={link}
            maxLength={500}
            onChange={(e) => {
              setTyped(e.target.value);
            }}
          />
        </Field>
        <Key icon="check" type="submit" disabled={save.isPending}>
          Mark as posted
        </Key>
      </div>
      {wrong}
    </form>
  );
}
