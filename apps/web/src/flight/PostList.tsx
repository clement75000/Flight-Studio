import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { flightUrl, post, saved, useOnPc } from '../shared/api';
import { copyText } from '../shared/copy';
import { errorText, Key, Trouble } from '../shared/ui';
import { DragHint, DragPicture } from './DragPicture';
import { beginning, partOf, tooLong, type Take } from './posting';
import { Icon } from '../shared/Icon';

/** Downloads a file, on any device. On the PC it is also shown in its folder. */
export function FileKey({
  id,
  path,
  at,
  name,
  main = false,
  onTake,
}: {
  id: string;
  path: string;
  at?: number;
  name: string;
  main?: boolean;
  onTake?: () => void;
}) {
  const onPc = useOnPc();
  const show = useMutation({
    mutationFn: () => post(`${flightUrl(id)}/reveal`, { path }),
    onSuccess: () => onTake?.(),
  });
  return (
    <>
      {onPc && (
        <Key
          icon="folder"
          {...(main ? { look: 'main' as const } : {})}
          aria-label={`Show in folder: ${name}`}
          onClick={() => {
            show.mutate();
          }}
        >
          Show in folder
        </Key>
      )}
      <a
        className={`key ${main && !onPc ? 'main' : ''}`}
        href={saved(id, path, at === undefined ? undefined : Math.round(at))}
        download
        aria-label={`Download ${name}`}
        onClick={onTake}
      >
        <Icon name="download" />
        Download
      </a>
      {show.error && <Trouble>{errorText(show.error)}</Trouble>}
    </>
  );
}

export interface PostFilm {
  readonly file: string;
  readonly at?: number;
  readonly about: string;
  /** What it is called in the list: `Film`, or `Video` for a highlight or a Short. */
  readonly name: string;
}
/** Everything to take to the site, in its order. What was taken has a tick until it changes. */
export function PostList({
  id,
  film,
  list,
  ready,
  taken,
  onTake,
  onChange,
  onBlanks,
  open,
  upright = false,
  subtitles,
}: {
  id: string;
  film: PostFilm | null;
  list: readonly Take[];
  /** Nothing has to be made again first. */
  ready: boolean;
  /** What was taken, by the name of its row. */
  taken: Readonly<Record<string, string>>;
  onTake: (name: string, what: string) => void;
  /** Goes to where this one is chosen. */
  onChange: (x: Take) => void;
  onBlanks: () => void;
  /** The tab that is open: its rows are marked. */
  open?: string | undefined;
  upright?: boolean;
  /** The file for what is spoken. It has no number: a site can do without. */
  subtitles?: { readonly file: string; readonly at: number } | undefined;
}) {
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState('');
  const take = (name: string, what: string, words: string) => {
    onTake(name, what);
    setSaid(words);
    setFailed('');
  };
  const rows = [
    ...(film ? [{ name: film.name, what: film.file }] : []),
    ...list.map((x) => ({ name: x.name, what: x.kind === 'text' ? x.text.text : x.file })),
  ];
  // The one to take now stands out.
  const next = ready ? rows.find((r) => taken[r.name] !== r.what)?.name : undefined;
  return (
    <>
      <ol className="post-list" aria-label="What to post">
        {film && (
          <Row n={1} name={film.name} about={film.about} done={taken[film.name] === film.file}>
            <div className="file-keys">
              <FileKey
                id={id}
                path={film.file}
                {...(film.at === undefined ? {} : { at: film.at })}
                name={`the ${film.name.toLowerCase()}`}
                main={next === film.name}
                onTake={() => {
                  take(film.name, film.file, '');
                }}
              />
            </div>
          </Row>
        )}
        {list.map((x, i) => {
          const n = i + (film ? 2 : 1);
          if (x.kind === 'picture')
            return (
              <Row
                key={x.name}
                n={n}
                name={x.name}
                says={<DragHint onto={film ? 'YouTube' : 'the site'} />}
                whole
                onChange={() => {
                  onChange(x);
                }}
                done={taken[x.name] === x.file}
                on={partOf(x) === open}
              >
                <div className={`post-picture ${upright ? 'tall-one' : ''}`}>
                  <DragPicture
                    id={id}
                    file={x.file}
                    alt={`${x.name} to post`}
                    onTake={() => {
                      take(x.name, x.file, '');
                    }}
                  />
                </div>
                <div className="file-keys stacked">
                  <FileKey
                    id={id}
                    path={`publish/${x.file}`}
                    name={`the ${x.name.toLowerCase()}`}
                    main={next === x.name}
                    onTake={() => {
                      take(x.name, x.file, '');
                    }}
                  />
                </div>
              </Row>
            );
          const { text, blanks } = x.text;
          return (
            <Row
              key={x.name}
              n={n}
              name={x.name}
              done={taken[x.name] === text}
              on={partOf(x) === open}
              about={tooLong(x.text) && `Too long: ${x.text.count} of ${x.text.limit}`}
              wrong={tooLong(x.text)}
              {...(blanks.length ? {} : { says: beginning(text) })}
              whole={x.name === 'Title'}
              onChange={() => {
                onChange(x);
              }}
              blanks={blanks.length}
              onBlanks={onBlanks}
            >
              <CopyKey
                name={x.name}
                main={next === x.name}
                text={text}
                onCopy={() => {
                  take(
                    x.name,
                    text,
                    `${x.name} copied${blanks.length ? ', with blanks still open' : ''}.`,
                  );
                }}
                onFail={() => {
                  setFailed(
                    'This browser did not let the page copy. Select the text on this page and copy it.',
                  );
                }}
              />
            </Row>
          );
        })}
        {subtitles && (
          <li>
            <Icon name="mic" />
            <div className="post-words">
              <strong>Subtitles</strong>
              <span className="post-says">For what is spoken, if you want them</span>
            </div>
            <div className="file-keys stacked">
              <FileKey id={id} path={subtitles.file} at={subtitles.at} name="the subtitles" />
            </div>
          </li>
        )}
      </ol>
      <p role="status" className="only-spoken">
        {said}
      </p>
      {failed && <Trouble>{failed}</Trouble>}
    </>
  );
}

function Row({
  n,
  name,
  about,
  says,
  whole = false,
  onChange,
  wrong = false,
  blanks = 0,
  onBlanks,
  done,
  on = false,
  children,
}: {
  n: number;
  name: string;
  about?: React.ReactNode;
  /** The words themselves, or how they begin. What is still open in them is said instead. */
  says?: React.ReactNode;
  /** On two lines, where one is too short. */
  whole?: boolean;
  /** Where there is something to choose, its name leads there. */
  onChange?: () => void;
  wrong?: boolean;
  blanks?: number;
  onBlanks?: () => void;
  done: boolean;
  on?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className={`${done ? 'done' : ''} ${on ? 'on' : ''}`}>
      <span className="sign" {...(done ? { role: 'img', 'aria-label': 'Taken' } : {})}>
        {done ? '✓' : n}
      </span>
      <div className="post-words">
        {onChange ? (
          <button type="button" onClick={onChange}>
            <span className="post-name">
              <strong>{name}</strong>
              <Icon name="pen" size={16} />
              <span className="only-spoken">, change it.</span>
            </span>
            {says && <span className={`post-says ${whole ? 'whole' : ''}`}>{says}</span>}
          </button>
        ) : (
          <strong>{name}</strong>
        )}
        {about && (
          <span className={wrong ? '' : 'quiet time'}>
            {wrong && <b aria-hidden="true">! </b>}
            {about}
          </span>
        )}
        {blanks > 0 && (
          <Key look="quiet" onClick={onBlanks}>
            {blanks === 1 ? '1 blank to fill in' : `${blanks} blanks to fill in`}
          </Key>
        )}
      </div>
      {children}
    </li>
  );
}

function CopyKey({
  name,
  main,
  text,
  onCopy,
  onFail,
}: {
  name: string;
  main: boolean;
  text: string;
  onCopy: () => void;
  onFail: () => void;
}) {
  const [copied, setCopied] = useState('');
  return (
    <Key
      {...(main ? { look: 'main' as const } : {})}
      icon={copied && copied === text ? 'check' : 'copy'}
      aria-label={`Copy the ${name.toLowerCase()}`}
      onClick={() => {
        copyText(text).then(() => {
          setCopied(text);
          setTimeout(() => {
            setCopied('');
          }, 2500);
          onCopy();
        }, onFail);
      }}
    >
      {copied && copied === text ? 'Copied' : 'Copy'}
    </Key>
  );
}
