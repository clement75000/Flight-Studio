import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  fillIn,
  partCount,
  type CopyPart,
  type CopyPiece,
  type FlightView,
  type Kit as KitView,
  type KitChoices,
} from '@flight-studio/core';
import { call, flightUrl, keys, media, post, queries, useKit, useOnPc } from '../shared/api';
import { copyText } from '../shared/copy';
import { errorText, Field, Key, Trouble } from '../shared/ui';

/** What Claude wrote for posting, with the user's choices: one title, one thumbnail, and what only they know. */
export function Kit({ v }: { v: FlightView }) {
  const { data } = useKit(v.id);
  return data?.pieces.length ? <Pieces v={v} kit={data} /> : null;
}

function Pieces({ v, kit }: { v: FlightView; kit: KitView }) {
  const [mine, setMine] = useState(kit.choices);
  const save = useMutation({
    mutationFn: (to: KitChoices) => call('PUT', `${flightUrl(v.id)}/kit`, to),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.kit(v.id) }),
  });
  const settle = (to: Partial<KitChoices>) => {
    const next = { ...mine, ...to };
    setMine(next);
    save.mutate(next);
  };
  const holes = [...new Set(kit.pieces.flatMap((p) => p.holes))];
  const open = holes.filter((h) => !mine.fills[h]?.trim()).length;
  return (
    <>
      {holes.length > 0 && (
        <section className="kit-group" aria-label="Only you know">
          <h2>Only you know</h2>
          <p role="status">
            {open
              ? `Fill ${open === 1 ? 'this' : 'these'} in before you post. It goes into every text below.`
              : 'All filled in, in every text below.'}
          </p>
          <div className="holes">
            {holes.map((h) => (
              <Field key={h} label={named(h)}>
                <input
                  value={mine.fills[h] ?? ''}
                  maxLength={500}
                  onChange={(e) => {
                    setMine({ ...mine, fills: { ...mine.fills, [h]: e.target.value } });
                  }}
                  onBlur={() => {
                    save.mutate(mine);
                  }}
                />
              </Field>
            ))}
          </div>
        </section>
      )}
      {save.error && <Trouble>{errorText(save.error)}</Trouble>}
      {kit.pieces.map((p) => (
        <Piece key={p.file} v={v} piece={p} mine={mine} settle={settle} />
      ))}
    </>
  );
}
/** `[LIVERY AUTHOR]` as a label. */
const named = (hole: string) => {
  const words = hole.slice(1, -1).toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function Piece({
  v,
  piece,
  mine,
  settle,
}: {
  v: FlightView;
  piece: CopyPiece;
  mine: KitChoices;
  settle: (to: Partial<KitChoices>) => void;
}) {
  const parts = piece.parts.map((x) => {
    const text = fillIn(x.text, mine.fills);
    return { ...x, text, count: partCount(x.label, text), was: x.text };
  });
  const titles = parts.filter((x) => /title/i.test(x.label));
  // One title is a text like any other.
  const many = titles.length > 1;
  const title = titles.find((x) => x.was === mine.titles[piece.file]) ?? titles[0];
  return (
    <section className="stack" aria-label={piece.title}>
      <h2>{piece.title}</h2>
      {many && title && (
        <fieldset className="kit-group">
          <legend className="only-spoken">Title</legend>
          <h3>Choose a title</h3>
          <div className="titles">
            {titles.map((x) => (
              <label key={x.label} className={x === title ? 'on' : ''}>
                <input
                  type="radio"
                  name={`title ${piece.file}`}
                  checked={x === title}
                  onChange={() => {
                    settle({ titles: { ...mine.titles, [piece.file]: x.was } });
                  }}
                />
                <span className="grow wrap">{x.text}</span>
                <Length part={x} />
              </label>
            ))}
          </div>
          <Copy text={title.text} name="the title" />
        </fieldset>
      )}
      <Thumbnails v={v} piece={piece} mine={mine} settle={settle} />
      {parts
        .filter((x) => !many || !titles.includes(x))
        .map((x) => (
          <div key={x.label} className="part">
            <div className="grow">
              <h3>
                {x.label} <Length part={x} />
              </h3>
              <p className="lines">{x.text}</p>
            </div>
            <Copy text={x.text} name={x.label} short />
          </div>
        ))}
    </section>
  );
}

function Thumbnails({
  v,
  piece,
  mine,
  settle,
}: {
  v: FlightView;
  piece: CopyPiece;
  mine: KitChoices;
  settle: (to: Partial<KitChoices>) => void;
}) {
  const onPc = useOnPc();
  const { pictures } = piece;
  const picture = pictures.find((f) => f === mine.pictures[piece.file]) ?? pictures[0];
  if (!picture) return null;
  return (
    <fieldset className="kit-group">
      <legend className="only-spoken">Thumbnail</legend>
      <h3>Choose a thumbnail</h3>
      <div className="pictures">
        {pictures.map((f, i) => (
          <label key={f} className={f === picture ? 'on' : ''}>
            <input
              type="radio"
              name={`picture ${piece.file}`}
              checked={f === picture}
              onChange={() => {
                settle({ pictures: { ...mine.pictures, [piece.file]: f } });
              }}
            />
            <img src={media(v.id, `publish/${f}`)} alt={`Thumbnail ${i + 1}`} loading="lazy" />
          </label>
        ))}
      </div>
      {onPc ? (
        <Key
          onClick={() => {
            void post(`${flightUrl(v.id)}/reveal`, { path: `publish/${picture}` }).catch(() => {});
          }}
        >
          Show this thumbnail in its folder
        </Key>
      ) : (
        <a className="key" href={media(v.id, `publish/${picture}`)} download>
          Download this thumbnail
        </a>
      )}
    </fieldset>
  );
}

function Length({ part }: { part: CopyPart }) {
  if (part.limit === null) return null;
  const over = part.count > part.limit;
  return (
    <span className="quiet time length">
      {over && <b className="sign">!</b>}
      {part.count} of {part.limit}
      {over && ', too long'}
    </span>
  );
}

function Copy({ text, name, short = false }: { text: string; name: string; short?: boolean }) {
  const [state, setState] = useState<'' | 'Copied' | 'Select the text and copy it'>('');
  const copy = () => {
    copyText(text).then(
      () => {
        setState('Copied');
        setTimeout(() => {
          setState('');
        }, 2500);
      },
      () => {
        setState('Select the text and copy it');
      },
    );
  };
  return (
    <Key onClick={copy} aria-label={`Copy ${name}`}>
      {state || (short ? 'Copy' : `Copy ${name}`)}
    </Key>
  );
}
