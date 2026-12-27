import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { FlightView, Kit as KitView, KitChoices } from '@flight-studio/core';
import { call, flightUrl, keys, media, queries } from '../shared/api';
import { size } from '../shared/format';
import { errorText, Trouble } from '../shared/ui';
import { Before, Pictures, Text, Titles } from './Choose';
import { Files } from './Files';
import { DoKey, KitCost } from './KitKeys';
import { tooShort } from './music';
import { PostList, type PostFilm } from './PostList';
import { Subtitles } from './Subtitles';
import { postingNotes, settled, takes } from './posting';

/** The desk to post from: the film as it will look and what to take along, beside what is still to choose. */
export function Kit({ v, kit }: { v: FlightView; kit: KitView }) {
  const [mine, setMine] = useState(kit.choices);
  const [open, setOpen] = useState(0);
  const [taken, setTaken] = useState<Readonly<Record<string, Readonly<Record<string, string>>>>>(
    {},
  );
  const blanks = useRef<HTMLDivElement>(null);
  const save = useMutation({
    // The page may be closed right after a choice: the browser still sends it.
    mutationFn: (to: KitChoices) => call('PUT', `${flightUrl(v.id)}/kit`, to, true),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.kit(v.id) }),
  });
  const settle = (to: Partial<KitChoices>) => {
    const next = { ...mine, ...to };
    setMine(next);
    save.mutate(next);
  };
  const piece = kit.pieces[open] ?? kit.pieces[0];
  if (!piece) return null;
  const now = settled(piece, mine);
  const old = behind(v, kit);
  const film = piece === kit.pieces[0] ? filmOf(v, kit) : ownFilm(piece.video);
  const holes = [...new Set(kit.pieces.flatMap((p) => p.holes))];
  return (
    <>
      {old && <Outdated id={v.id} what={old} />}
      {kit.pieces.length > 1 && (
        <div className="tabs" role="group" aria-label="What to post">
          {kit.pieces.map((p, i) => (
            <button
              key={p.file}
              type="button"
              aria-pressed={p === piece}
              onClick={() => {
                setOpen(i);
              }}
            >
              {p.title}
            </button>
          ))}
        </div>
      )}
      <div className="desk" key={piece.file}>
        <section className="desk-post stack" aria-label="Post it">
          {film && (
            <video
              className="screen"
              controls
              preload="metadata"
              aria-label="The film"
              src={media(v.id, film.file, film.at === undefined ? undefined : Math.round(film.at))}
              {...(now.picture ? { poster: media(v.id, `publish/${now.picture}`) } : {})}
            />
          )}
          {!film && now.picture && (
            <img className="screen" src={media(v.id, `publish/${now.picture}`)} alt="To post" />
          )}
          <h2 className="wrap">{now.title?.text ?? piece.title}</h2>
          <PostList
            id={v.id}
            film={film}
            list={takes(now, film !== null)}
            ready={!old}
            taken={taken[piece.file] ?? {}}
            onTake={(name, what) => {
              setTaken((t) => ({ ...t, [piece.file]: { ...t[piece.file], [name]: what } }));
            }}
            onBlanks={() => {
              const fields = [...(blanks.current?.querySelectorAll('input') ?? [])];
              (fields.find((f) => !f.value.trim()) ?? fields[0])?.focus();
            }}
          />
          {!old && v.films[0]?.subtitles && (
            <Subtitles id={v.id} file={v.films[0].subtitles} at={v.films[0].at} />
          )}
          <p className="quiet">You post it yourself: the studio never uploads anything.</p>
        </section>
        <div className="stack desk-choose">
          {save.error && <Trouble>{errorText(save.error)}</Trouble>}
          {tooShort(v.films[0]) && (
            <Trouble>
              <p>{tooShort(v.films[0])}</p>
            </Trouble>
          )}
          {kit.problems && (
            <Trouble>
              <p className="wrap">{kit.problems}</p>
            </Trouble>
          )}
          <Before
            ref={blanks}
            holes={holes}
            fills={mine.fills}
            notes={postingNotes(piece, kit)}
            onFill={(hole, by) => {
              setMine({ ...mine, fills: { ...mine.fills, [hole]: by } });
            }}
            onDone={() => {
              save.mutate(mine);
            }}
          />
          {now.titles.length > 1 && (
            <Titles
              post={now}
              onChoose={(was) => {
                settle({ titles: { ...mine.titles, [piece.file]: was } });
              }}
            />
          )}
          {piece.pictures.length > 1 && (
            <Pictures
              id={v.id}
              piece={piece}
              chosen={now.picture}
              onChoose={(f) => {
                settle({ pictures: { ...mine.pictures, [piece.file]: f } });
              }}
            />
          )}
          {now.texts.map((x) => (
            <Text key={x.label} text={x} />
          ))}
          <Files id={v.id} piece={piece} />
          {v.cut && !old && <Again v={v} />}
        </div>
      </div>
    </>
  );
}

const ownFilm = (file: string | null): PostFilm | null =>
  file ? { file: `publish/${file}`, about: '' } : null;
/** The kit's own copy has the name to upload it by. After a new render it is the old film. */
function filmOf(v: FlightView, kit: KitView): PostFilm | null {
  const film = v.films[0];
  const own = ownFilm(kit.pieces[0]?.video ?? null);
  if (!film) return own;
  return { file: (!kit.stale && own?.file) || film.file, at: film.at, about: size(film.bytes) };
}

/** What is behind, and so comes before posting: the film after a change to the cut, or the kit after a render. */
function behind(v: FlightView, kit: KitView): 'render' | 'publish' | null {
  if (v.cut && v.films[0]?.current === false) return 'render';
  return kit.stale ? 'publish' : null;
}
function Outdated({ id, what }: { id: string; what: 'render' | 'publish' }) {
  return (
    <div className="verdict" role="status">
      <span className="sign" aria-hidden="true">
        !
      </span>
      <div className="grow">
        <p>
          {what === 'render'
            ? 'You changed the cut or the sound since this film was rendered. Render it again before you post.'
            : 'The film was rendered again after this kit was made: its chapters and thumbnails may not fit.'}
        </p>
        {what === 'publish' && <KitCost />}
      </div>
      <DoKey id={id} kind={what} again main />
    </div>
  );
}

function Again({ v }: { v: FlightView }) {
  return (
    <details>
      <summary>A new kit or a new render</summary>
      <div className="stack">
        <p>
          A new kit takes the place of these texts and thumbnails. A new render only makes the same
          film again, unless you change the cut.
        </p>
        <div className="row">
          <DoKey id={v.id} kind="publish" again />
          <DoKey id={v.id} kind="render" again />
        </div>
        <KitCost />
      </div>
    </details>
  );
}
