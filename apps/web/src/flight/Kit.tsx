import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  FILM,
  FULL_FLIGHT,
  isUpright,
  videoOf,
  type FlightView,
  type Kit as KitView,
  type KitChoices,
} from '@flight-studio/core';
import { call, flightUrl, keys, media, queries } from '../shared/api';
import { Fold } from '../shared/Fold';
import { size } from '../shared/format';
import { Icon } from '../shared/Icon';
import { goToTab, TabPanel, tabPanel, Tabs, useTab, type Tab } from '../shared/Tabs';
import { errorText, Trouble } from '../shared/ui';
import { Before, Links, Pictures, Text, Titles } from './Choose';
import { Files } from './Files';
import { DoKey, KitCost } from './KitKeys';
import { leftOut, pieceName, toAdd, whereOld } from './kit-videos';
import { tooShort } from './music';
import { PostList, type PostFilm } from './PostList';
import { PostedPart } from './PostedPart';
import { textsName } from './desk';
import { OWN, OwnPictures } from './OwnPictures';
import { isLink, partOf, postingNotes, settled, takes, tooLong, wholeLinks } from './posting';

const PARTS = ['title', 'thumbnail', 'texts', 'before'] as const;

/** The desk to post from: the film as it will look, what to take along, and what is still to choose. */
export function Kit({ v, kit }: { v: FlightView; kit: KitView }) {
  const [mine, setMine] = useState(kit.choices);
  // The page shows this only for a kit with something in it.
  const files = kit.pieces.map((p) => p.file) as [string, ...string[]];
  const [file, openPiece] = useTab(files, { part: 'post' });
  const [part, openPart] = useTab(PARTS);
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
  const filling = {
    fills: mine.fills,
    onFill: (hole: string, by: string) => {
      setMine({ ...mine, fills: { ...mine.fills, [hole]: by } });
    },
    onDone: () => {
      settle({ fills: wholeLinks(mine.fills) });
    },
  };
  /** The first blank still to fill in, wherever it is asked for from. */
  const wanted = useRef(false);
  const toBlank = () => {
    const fields = [...(blanks.current?.querySelectorAll('input') ?? [])];
    (fields.find((f) => !f.value.trim()) ?? fields[0])?.focus();
    wanted.current = false;
  };
  useEffect(() => {
    if (wanted.current && part === 'before') toBlank();
  }, [part]);
  const piece = kit.pieces.find((p) => p.file === file) ?? kit.pieces[0];
  if (!piece) return null;
  const now = settled(piece, mine);
  const of = videoOf(kit, piece.file);
  const old = behind(v, kit);
  // The first is the long film's; the others have a video of their own.
  const long = piece === kit.pieces[0];
  const film = long ? filmOf(v, kit) : ownFilm(piece.video);
  const mineIs = kit.videos.find((x) => x.text === piece.file);
  const upright = isUpright(piece.file, mineIs?.of);
  const holes = [...new Set(kit.pieces.flatMap((p) => p.holes))];
  const notes = postingNotes(piece, kit);
  const blank = holes.filter((h) => !mine.fills[h]?.trim()).length;
  const backs = kit.backs[piece.file] ?? [];
  const wrong = (
    <>
      {long && tooShort(v.films[0]) && (
        <Trouble>
          <p>{tooShort(v.films[0])}</p>
        </Trouble>
      )}
      {kit.problems[piece.file] && (
        <Trouble>
          <p className="wrap">{kit.problems[piece.file]}</p>
        </Trouble>
      )}
    </>
  );
  // Also with one title and one picture, as a Short has: the user can add their own.
  const tabs: Tab<(typeof PARTS)[number]>[] = [
    {
      id: 'title',
      name: 'Title',
      needs: now.title !== null && tooLong(now.title) && 'too long',
    },
  ];
  if (piece.pictures.length || backs.length) tabs.push({ id: 'thumbnail', name: 'Thumbnail' });
  if (now.texts.length)
    tabs.push({
      id: 'texts',
      name: textsName(now.texts.map((x) => x.label)),
      needs: now.texts.some(tooLong) && 'too long',
    });
  if (holes.length || notes)
    tabs.push({
      id: 'before',
      name: 'Before you post',
      needs: blank > 0 && (blank === 1 ? '1 blank to fill in' : `${blank} blanks to fill in`),
    });
  // Another film's kit may not have the tab that was open.
  const shown = (tabs.find((t) => t.id === part) ?? tabs[0])?.id;
  return (
    <>
      {(old || toAdd(kit.videos) || leftOut(kit.videos)) && (
        <div className="notices">
          {old && <Outdated id={v.id} what={old} />}
          {/* The highlight and the Shorts don't wait for the film: they have videos of their own. */}
          <Lacking id={v.id} videos={kit.videos} main={!old} />
          <Left id={v.id} videos={kit.videos} />
        </div>
      )}
      {kit.pieces.length > 1 && (
        <Tabs
          label="What to post"
          part="post"
          tabs={kit.pieces.map((p) => ({
            id: p.file,
            ...pieceName(p.title),
            icon: isUpright(p.file, kit.videos.find((x) => x.text === p.file)?.of)
              ? 'shorts'
              : 'film',
            done: kit.posted[videoOf(kit, p.file)] !== undefined && 'posted',
          }))}
          open={piece.file}
          onOpen={openPiece}
        />
      )}
      <div
        className={`desk ${upright ? 'upright-desk' : ''}`}
        key={piece.file}
        {...(kit.pieces.length > 1 ? tabPanel(piece.file, 'post') : {})}
      >
        <section className="desk-film stack" aria-label="How it will look">
          {film && (
            <video
              className={upright ? 'upright' : 'screen'}
              controls
              preload="metadata"
              aria-label={long ? 'The film' : 'The video'}
              src={media(v.id, film.file, film.at === undefined ? undefined : Math.round(film.at))}
              {...(now.picture ? { poster: media(v.id, `publish/${now.picture}`) } : {})}
            />
          )}
          {!film && now.picture && (
            <img className="screen" src={media(v.id, `publish/${now.picture}`)} alt="To post" />
          )}
          <h2 className="display wrap">{now.title?.text ?? piece.title}</h2>
          {/* Under an upright video there is no room for it. */}
          {!upright && wrong}
        </section>
        <section className="desk-post stack" aria-label="Post it">
          {upright && wrong}
          <PostList
            id={v.id}
            film={film}
            list={takes(now, film !== null)}
            ready={long ? !old : mineIs?.state !== 'changed'}
            taken={taken[piece.file] ?? {}}
            onTake={(name, what) => {
              setTaken((t) => ({ ...t, [piece.file]: { ...t[piece.file], [name]: what } }));
            }}
            onChange={(x) => {
              const to = partOf(x);
              openPart(to);
              goToTab(to);
            }}
            open={shown}
            upright={upright}
            subtitles={
              long && !old && v.films[0]?.subtitles
                ? { file: v.films[0].subtitles, at: v.films[0].at }
                : undefined
            }
            onBlanks={() => {
              wanted.current = true;
              if (shown === 'before') toBlank();
              else openPart('before');
            }}
          />
          <PostedPart
            key={of}
            id={v.id}
            of={of}
            posted={kit.posted[of]}
            known={of === FILM ? (mine.fills[FULL_FLIGHT] ?? '') : ''}
            onPosted={(link) => {
              // The other videos lead to the film. What the user filled in there themselves stays.
              if (of === FILM && link && !mine.fills[FULL_FLIGHT]?.trim())
                settle({ fills: { ...mine.fills, [FULL_FLIGHT]: link } });
            }}
          />
        </section>
        <div className="stack desk-choose">
          {save.error && <Trouble>{errorText(save.error)}</Trouble>}
          {shown && (
            <Tabs
              label="What to choose"
              stays="column"
              tabs={tabs}
              open={shown}
              onOpen={openPart}
            />
          )}
          <div className="desk-room">
            {shown === 'title' && (
              <TabPanel id="title">
                <Titles
                  post={now}
                  own={mine.own[piece.file] ?? ''}
                  onChoose={(was) => {
                    settle({ titles: { ...mine.titles, [piece.file]: was } });
                  }}
                  onOwn={(text) => {
                    // What is being written is what is wanted. Emptied, Claude's first is chosen again.
                    setMine({
                      ...mine,
                      own: { ...mine.own, [piece.file]: text },
                      titles: { ...mine.titles, [piece.file]: text.trim() },
                    });
                  }}
                  onDone={() => {
                    save.mutate(mine);
                  }}
                />
              </TabPanel>
            )}
            {shown === 'thumbnail' && (
              <TabPanel id="thumbnail">
                {piece.pictures.length > 0 && (
                  <Pictures
                    id={v.id}
                    piece={piece}
                    chosen={now.picture}
                    upright={upright}
                    onChoose={(f) => {
                      settle({ pictures: { ...mine.pictures, [piece.file]: f } });
                    }}
                    onRemoved={(f) => {
                      // Its name may be given to a new one, which nobody has chosen.
                      const { [piece.file]: was, ...rest } = mine.pictures;
                      if (was === f) settle({ pictures: rest });
                    }}
                  />
                )}
                {backs.length > 0 && (
                  <Fold title={OWN} as="h2" icon="image" panel open={!piece.pictures.length}>
                    <OwnPictures v={v} file={piece.file} backs={backs} />
                  </Fold>
                )}
              </TabPanel>
            )}
            {shown === 'texts' && (
              <TabPanel id="texts">
                <Links
                  {...filling}
                  holes={piece.holes.filter(
                    (h) => isLink(h) && now.texts.some((x) => x.was.includes(h)),
                  )}
                />
                {now.texts.map((x) => (
                  <Text key={x.label} text={x} />
                ))}
              </TabPanel>
            )}
            {shown === 'before' && (
              <TabPanel id="before">
                <Before {...filling} ref={blanks} holes={holes} notes={notes} />
              </TabPanel>
            )}
          </div>
        </div>
        <div className="desk-more">
          <p className="quiet">You post it yourself: the studio never uploads anything.</p>
          <Files id={v.id} piece={piece} />
          {v.cut && !old && <Again v={v} />}
        </div>
      </div>
    </>
  );
}

const ownFilm = (file: string | null): PostFilm | null =>
  file ? { file: `publish/${file}`, about: '', name: 'Video' } : null;
/** The kit's own copy has the name to upload it by. After a new render it is the old film. */
function filmOf(v: FlightView, kit: KitView): PostFilm | null {
  const film = v.films[0];
  const own = ownFilm(kit.pieces[0]?.video ?? null);
  if (!film) return own && { ...own, name: 'Film' };
  return {
    file: (!kit.stale && own?.file) || film.file,
    ...{ at: film.at, about: size(film.bytes), name: 'Film' },
  };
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

/** Videos that were made after the kit. Only they are asked for: what is there may be posted already. */
function Lacking({ id, videos, main }: { id: string; videos: KitView['videos']; main: boolean }) {
  const add = toAdd(videos);
  if (!add) return null;
  return (
    <div className="verdict" role="status">
      <span className="sign" aria-hidden="true">
        !
      </span>
      <div className="grow">
        <p>{add} Claude can add them, and leaves the rest of the kit as it is.</p>
        <KitCost />
      </div>
      <DoKey id={id} kind="publish" add main={main} />
    </div>
  );
}
/** Videos that are behind their own clips, and the way to where they are made again. */
function Left({ id, videos }: { id: string; videos: KitView['videos'] }) {
  const left = leftOut(videos);
  if (!left) return null;
  return (
    <div className="verdict" role="status">
      <p>{left}</p>
      <Link className="key" to={`/flight/${encodeURIComponent(id)}/${whereOld(videos)}`}>
        <Icon name="shorts" />
        Go to Shorts
      </Link>
    </div>
  );
}

function Again({ v }: { v: FlightView }) {
  return (
    <details>
      <summary>A new kit or a new render</summary>
      <div className="stack">
        <p>
          A new kit takes the place of these texts and thumbnails, for every video. A new render
          only makes the same film again, unless you change the cut.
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
