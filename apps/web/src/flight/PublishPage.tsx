import { useState } from 'react';
import type { CopyPart, FlightView } from '@flight-studio/core';
import { flightUrl, isOn, media, post, useDo, useJob, useKit, useOnPc } from '../shared/api';
import { copyText } from '../shared/copy';
import { size } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useView } from './FlightFrame';

export function PublishPage() {
  const v = useView();
  const act = useDo(v.id);
  const job = useJob(v.id);
  const busy = isOn(job);
  const film = v.films[0];
  const onPc = useOnPc();
  if (!v.cut)
    return (
      <div className="empty">
        <p>The film can be rendered when it has a cut.</p>
      </div>
    );
  return (
    <div className="two aside">
      <div className="stack">
        {film ? (
          <video className="screen" controls src={media(v.id, film.file, Math.round(film.at))} />
        ) : (
          <div className="empty">
            <h2>Render the film to see it here</h2>
            <p>
              The render makes the finished video in full quality, with its titles and chapters.
            </p>
          </div>
        )}
        <Kit v={v} />
      </div>
      <aside className="stack">
        <Panel title="The film">
          {film && (
            <p>
              {film.current ? 'This is your latest cut.' : 'You changed the cut since this render.'}{' '}
              <span className="quiet time">{size(film.bytes)}</span>
            </p>
          )}
          <Key
            {...(film?.current ? {} : { look: 'main' as const })}
            disabled={busy}
            onClick={() => {
              act.mutate({ kind: 'render' });
            }}
          >
            {film ? 'Render again' : 'Render the film'}
          </Key>
          {film && !onPc && (
            <a className="key" href={media(v.id, film.file, Math.round(film.at))} download>
              Download the film
            </a>
          )}
          {film && onPc && (
            <Key
              onClick={() => {
                void post(`${flightUrl(v.id)}/reveal`, { path: film.file }).catch(() => {});
              }}
            >
              Show in its folder
            </Key>
          )}
        </Panel>
        <Panel title="Publish kit">
          <p>
            Claude makes five thumbnails, titles, a description with chapters, and tags. You post
            them yourself: the studio never uploads anything.
          </p>
          <p className="quiet">
            This is Claude’s longest job: about 10 minutes, and $3 to $4 at API prices for a short
            film with Opus. A smaller model, under Settings, costs less.
          </p>
          <Key
            {...(film?.current && v.stage !== 'published' ? { look: 'main' as const } : {})}
            disabled={busy || !film}
            onClick={() => {
              act.mutate({ kind: 'publish' });
            }}
          >
            {v.stage === 'published' ? 'Make it again' : 'Make the publish kit'}
          </Key>
          <Usual of={[{ kind: 'Publish kit' }]} />
        </Panel>
        {act.error && <Trouble>{errorText(act.error)}</Trouble>}
      </aside>
    </div>
  );
}

function Kit({ v }: { v: FlightView }) {
  const { data } = useKit(v.id);
  const onPc = useOnPc();
  return (
    data?.pieces.map((piece) => (
      <section key={piece.file} className="stack">
        <h2>{piece.title}</h2>
        {piece.holes.length > 0 && (
          <Trouble>Fill these in before you post: {piece.holes.join(', ')}</Trouble>
        )}
        <ul className="pictures">
          {piece.pictures.map((f, i) => {
            const src = media(v.id, `publish/${f}`);
            const picture = (does: string) => (
              <img src={src} alt={`Thumbnail ${i + 1}. Press to ${does}`} loading="lazy" />
            );
            return (
              <li key={f}>
                {onPc ? (
                  <button
                    type="button"
                    onClick={() => {
                      void post(`${flightUrl(v.id)}/reveal`, { path: `publish/${f}` }).catch(
                        () => {},
                      );
                    }}
                  >
                    {picture('show the file')}
                  </button>
                ) : (
                  <a href={src} download>
                    {picture('download it')}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
        {piece.parts.map((x, i) => (
          <Part key={i} part={x} />
        ))}
      </section>
    )) ?? null
  );
}

function Part({ part }: { part: CopyPart }) {
  const [state, setState] = useState<'' | 'Copied' | 'Select the text and copy it'>('');
  const over = part.limit !== null && part.count > part.limit;
  const copy = () => {
    copyText(part.text).then(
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
    <div className="part">
      <div className="grow">
        <h3>
          {part.label}{' '}
          {part.limit !== null && (
            <span className="quiet time">
              {over && <b className="sign">!</b>}
              {part.count} of {part.limit}
              {over && ', too long'}
            </span>
          )}
        </h3>
        <p className="lines">{part.text}</p>
      </div>
      <Key onClick={copy} aria-label={`Copy ${part.label}`}>
        {state || 'Copy'}
      </Key>
    </div>
  );
}
