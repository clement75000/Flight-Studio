import { useMutation } from '@tanstack/react-query';
import { useState, type Ref } from 'react';
import type { CopyPiece, KitChoices } from '@flight-studio/core';
import { Markdown } from '../chat/Markdown';
import { call, flightUrl, keys, queries } from '../shared/api';
import { errorText, Field, Key, Trouble } from '../shared/ui';
import { DragHint, DragPicture } from './DragPicture';
import { around, isLink, named, nearLimit, tooLong, type Post, type PostText } from './posting';

interface Filling {
  ref?: Ref<HTMLDivElement> | undefined;
  holes: readonly string[];
  fills: KitChoices['fills'];
  onFill: (hole: string, by: string) => void;
  onDone: () => void;
}
function Blanks({ ref, holes, fills, onFill, onDone }: Filling) {
  return (
    <div className="blanks" ref={ref}>
      {holes.map((h) => (
        <Field key={h} label={named(h)}>
          <input
            {...(isLink(h) ? { inputMode: 'url', placeholder: 'https://youtu.be/…' } : {})}
            value={fills[h] ?? ''}
            maxLength={500}
            onChange={(e) => {
              onFill(h, e.target.value);
            }}
            onBlur={onDone}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onDone();
            }}
          />
        </Field>
      ))}
    </div>
  );
}

/** The link to the full video, asked for right above the texts it goes into. */
export function Links(p: Filling) {
  if (!p.holes.length) return null;
  return (
    <section className="panel" aria-label="Link to the full video">
      <h2>Link to the full video</h2>
      <p>Post the full video first, then paste its address here. It goes into every text.</p>
      <Blanks {...p} />
    </section>
  );
}

/** What only the user knows, and what Claude says to look at. */
export function Before({ ref, holes, fills, notes, onFill, onDone }: Filling & { notes: string }) {
  if (!holes.length && !notes) return null;
  const open = holes.filter((h) => !fills[h]?.trim()).length;
  return (
    <section className="panel" aria-label="Before you post">
      <h2>Before you post</h2>
      {holes.length > 0 && (
        <>
          <p role="status">
            {open
              ? `Only you know ${open === 1 ? 'this' : 'these'}. What you fill in goes into every text.`
              : 'All filled in, in every text.'}
          </p>
          <Blanks ref={ref} holes={holes} fills={fills} onFill={onFill} onDone={onDone} />
        </>
      )}
      {notes && (
        <details open={holes.length === 0}>
          <summary>Claude’s notes for posting</summary>
          <Markdown text={notes} />
        </details>
      )}
    </section>
  );
}

const Pick = () => <span className="tag">Claude’s pick</span>;

export function Titles({
  post,
  own,
  onChoose,
  onOwn,
  onDone,
}: {
  post: Post;
  /** The title the user wrote, as they are typing it. */
  own: string;
  onChoose: (was: string) => void;
  onOwn: (text: string) => void;
  onDone: () => void;
}) {
  const mine = post.titles.find((x) => x.own);
  return (
    <fieldset className="panel">
      <legend className="only-spoken">Title</legend>
      <h2>Title</h2>
      <div className="titles">
        {post.titles
          .filter((x) => !x.own)
          .map((x, i) => (
            <label key={x.label} className={x === post.title ? 'on' : ''}>
              <input
                type="radio"
                name="title"
                checked={x === post.title}
                onChange={() => {
                  onChoose(x.was);
                }}
              />
              <span className="grow wrap">
                {x.text} {i === 0 && <Pick />}
              </span>
              {nearLimit(x) && <Length text={x} />}
            </label>
          ))}
        <div className={`own-title ${mine && mine === post.title ? 'on' : ''}`}>
          <input
            type="radio"
            name="title"
            aria-label="Your own title"
            checked={mine !== undefined && mine === post.title}
            disabled={!mine}
            onChange={() => {
              if (mine) onChoose(mine.was);
            }}
          />
          <input
            className="grow"
            aria-label="Write your own title"
            placeholder="Write your own title"
            value={own}
            maxLength={300}
            onChange={(e) => {
              onOwn(e.target.value);
            }}
            onBlur={onDone}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onDone();
            }}
          />
          {mine && nearLimit(mine) && <Length text={mine} />}
        </div>
      </div>
    </fieldset>
  );
}

export function Pictures({
  id,
  piece,
  chosen,
  upright,
  onChoose,
  onRemoved,
}: {
  id: string;
  piece: CopyPiece;
  chosen: string | null;
  upright: boolean;
  onChoose: (file: string) => void;
  onRemoved: (file: string) => void;
}) {
  return (
    <fieldset className="panel">
      <legend className="only-spoken">Thumbnail</legend>
      <h2>Thumbnail</h2>
      <DragHint onto="YouTube" />
      <div className={`pictures ${upright ? 'tall' : ''}`}>
        {piece.pictures.map((f, i) => (
          <label key={f} className={f === chosen ? 'on' : ''}>
            <input
              type="radio"
              name="thumbnail"
              checked={f === chosen}
              onChange={() => {
                onChoose(f);
              }}
            />
            <DragPicture id={id} file={f} alt={`Thumbnail ${i + 1}`} />
            {f === chosen && (
              <span className="sign" aria-hidden="true">
                ✓
              </span>
            )}
            {f === piece.pick && <span className="picture-pick">Claude’s pick</span>}
          </label>
        ))}
      </div>
      {chosen && (
        <RemovePicture
          key={chosen}
          id={id}
          file={chosen}
          n={piece.pictures.indexOf(chosen) + 1}
          onRemoved={onRemoved}
        />
      )}
    </fieldset>
  );
}

/** Deletes the chosen picture, after a second press. */
function RemovePicture({
  id,
  file,
  n,
  onRemoved,
}: {
  id: string;
  file: string;
  n: number;
  onRemoved: (file: string) => void;
}) {
  const [sure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: () => call('DELETE', `${flightUrl(id)}/kit/pictures`, { picture: file }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.kit(id) });
      onRemoved(file);
    },
  });
  return (
    <>
      <div className="row">
        <Key
          icon={sure ? 'undo' : 'trash'}
          look="quiet"
          aria-label={`${sure ? 'Keep' : 'Delete'} thumbnail ${n}`}
          onClick={() => {
            setSure(!sure);
          }}
        >
          {sure ? 'Keep it' : 'Delete the chosen one'}
        </Key>
        {sure && (
          <Key
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate();
            }}
          >
            Yes, delete it
          </Key>
        )}
      </div>
      {remove.error && <Trouble>{errorText(remove.error)}</Trouble>}
    </>
  );
}

/** A long text shows how it begins: it is copied whole, read or not. */
export function Text({ text }: { text: PostText }) {
  const long = text.text.length > 500 || text.text.split('\n').length > 9;
  const [whole, setWhole] = useState(false);
  return (
    <section className="panel" aria-label={text.label}>
      <header className="panel-head">
        <h2>{text.label}</h2>
        <Length text={text} />
      </header>
      <p className={`lines ${long && !whole ? 'folded' : ''}`}>
        {around(text.text, text.blanks).map((x, i) =>
          x.blank ? (
            <strong key={i} className="blank">
              {x.text}
            </strong>
          ) : (
            x.text
          ),
        )}
      </p>
      {long && (
        <Key
          look="quiet"
          className="flush"
          aria-expanded={whole}
          onClick={() => {
            setWhole(!whole);
          }}
        >
          {whole ? 'Show less' : 'Show all of it'}
        </Key>
      )}
    </section>
  );
}

function Length({ text }: { text: PostText }) {
  if (text.limit === null) return null;
  return (
    <span className="quiet time">
      {tooLong(text) && '! '}
      {text.count} of {text.limit}
      {tooLong(text) && ', too long'}
    </span>
  );
}
