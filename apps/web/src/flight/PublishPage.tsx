import { useState } from 'react';
import type { CopyPart, FlightView } from '@flight-studio/core';
import { flightUrl, isOn, media, post, useDo, useJob, useKit } from '../shared/api';
import { size } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { useView } from './FlightFrame';
import { Choose } from './Ideas';

export function PublishPage() {
  const v = useView();
  const act = useDo(v.id);
  const job = useJob(v.id);
  const busy = isOn(job) && job?.kind !== 'ideas';
  const film = v.films[0];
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
            disabled={busy}
            onClick={() => {
              act.mutate({ kind: 'render' });
            }}
          >
            {film ? 'Render again' : 'Render the film'}
          </Key>
          {film && (
            <Key
              onClick={() => {
                void post(`${flightUrl(v.id)}/reveal`, { path: film.file }).catch(() => {});
              }}
            >
              Show in its folder
            </Key>
          )}
        </Panel>
        <Choose
          v={v}
          step="publish"
          title={v.stage === 'published' ? 'Make the kit again' : 'How will you present it?'}
          about={
            <>
              <p>
                Choose an angle. Claude then makes five thumbnails, ten titles, a description with
                chapters, and tags to pick from. You post them yourself: the studio never uploads
                anything.
              </p>
              <p className="quiet">
                This is Claude’s longest job: about 10 minutes, and $3 to $4 at API prices for a
                short film with Opus. A smaller model, under Settings, costs less.
              </p>
            </>
          }
          offer="Offer me three angles"
          go={film?.current ? 'Make the publish kit' : 'Render, then make the kit'}
          example="Make people feel the crosswind"
          cost="Publish kit"
          busy={busy}
          error={null}
          onGo={(text) => {
            act.mutate({ kind: 'publish', text });
          }}
        />
        {act.error && <Trouble>{errorText(act.error)}</Trouble>}
      </aside>
    </div>
  );
}

function Kit({ v }: { v: FlightView }) {
  const { data } = useKit(v.id);
  return (
    data?.pieces.map((piece) => (
      <section key={piece.file} className="stack">
        <h2>{piece.title}</h2>
        {piece.holes.length > 0 && (
          <Trouble>Fill these in before you post: {piece.holes.join(', ')}</Trouble>
        )}
        <ul className="pictures">
          {piece.pictures.map((f, i) => (
            <li key={f}>
              <button
                type="button"
                onClick={() => {
                  void post(`${flightUrl(v.id)}/reveal`, { path: `publish/${f}` }).catch(() => {});
                }}
              >
                <img
                  src={media(v.id, `publish/${f}`)}
                  alt={`Thumbnail ${i + 1}. Press to show the file`}
                  loading="lazy"
                />
              </button>
            </li>
          ))}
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
    navigator.clipboard.writeText(part.text).then(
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
