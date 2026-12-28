import { useState } from 'react';
import {
  hasScreen,
  isDrawn,
  openerOf,
  phasesOf,
  titleLines,
  type Cut,
  type FlightView,
} from '@flight-studio/core';
import { flightUrl, media } from '../shared/api';
import { useNoPicture } from './pages';
import type { Player } from './player';

/** The page of an opening begins half a dissolve before its shots end. */
const COMES_IN = 0.25;

/** The picture, with what the render puts on it, and a word about the last edit. */
export function Screen({
  v,
  cut,
  p,
  said,
}: {
  v: FlightView;
  /** The cut that plays. */
  cut: Cut;
  p: Player;
  said: string;
}) {
  const c = p.current;
  const id = c?.id;
  const many = c && (id === 'intro' || id === 'outro') ? hasScreen(c.clip, id) : false;
  const text =
    c && !many && !isDrawn(c.clip) && p.where.at - c.from < 5
      ? {
          title: typeof c.clip['title'] === 'string' ? c.clip['title'] : '',
          sub: typeof c.clip['sub'] === 'string' ? c.clip['sub'] : '',
        }
      : null;
  const end = id === 'intro' || id === 'outro';
  const at = c?.clip['titleAt'];
  const place = at === 'top' || at === 'bottom' ? `card centre ${at}` : 'card centre';
  const { seen, under } = p.mix;
  return (
    <div className="screen two-up" aria-label={`Preview of ${v.title}`} role="group">
      {/* A dip to black fades the frame as one: a page that fades by itself lets the shot under it through. */}
      <div
        className={`frame ${many && id === 'outro' ? 'ending' : ''}`}
        style={{ opacity: under ? 1 : seen }}
      >
        {([0, 1] as const).map((n) => (
          <video
            key={n}
            ref={p.attach(n)}
            className={p.front === n ? 'front' : under ? 'under' : ''}
            style={{ opacity: p.front === n && under ? seen : 1 }}
            preload="auto"
            playsInline
            aria-hidden={p.front !== n}
            tabIndex={-1}
            onError={() => {
              p.loaded(n, false);
            }}
            onLoadedData={() => {
              p.loaded(n, true);
            }}
          />
        ))}
        <div className="over">
          {many && id === 'intro' && p.title === null && <span className="bars" />}
          {p.title !== null && <TitlePage v={v} cut={cut} seconds={p.title} />}
          {many && id === 'outro' && <EndPage v={v} cut={cut} />}
          {c && !end && <Strip cut={cut} id={c.id} />}
          {c && !end && cut.logo && <Logo v={v} />}
          {text && (text.title || text.sub) && (
            <div className={end ? place : 'card'}>
              {text.title && <strong>{text.title}</strong>}
              {text.sub && <span>{text.sub}</span>}
            </div>
          )}
          {c && typeof c.clip['speed'] === 'number' && c.clip['speed'] > 1 && (
            <span className="speed">×{c.clip['speed']}</span>
          )}
        </div>
      </div>
      <p className="said" role="status">
        {p.broken
          ? 'This footage can’t be shown. Check the server in the top bar, then reload the page.'
          : said}
      </p>
    </div>
  );
}

/** Which part of the flight this is, as the film counts them at its top left. */
function Strip({ cut, id }: { cut: Cut; id: string }) {
  const phases = phasesOf(cut);
  const here = cut.clips.findIndex((c) => c.id === id);
  const phase = cut.clips.slice(0, here + 1).findLast((c) => c.phase)?.phase ?? '';
  const at = phases.indexOf(phase);
  if (cut['progress'] === false || at < 0) return null;
  return (
    <div className="strip">
      <span className="strip-bars" aria-hidden>
        {phases.map((x, i) => (
          <i key={x} className={i === at ? 'lit' : i < at ? 'done' : ''} />
        ))}
      </span>
      <b>
        {at + 1}/{phases.length} <span>{phase}</span>
      </b>
    </div>
  );
}
function Logo({ v }: { v: FlightView }) {
  const [none, setNone] = useState(false);
  return none ? null : (
    <img
      className="film-logo"
      alt=""
      src={`${flightUrl(v.id)}/logo`}
      onError={() => {
        setNone(true);
      }}
    />
  );
}

/** A picture of a page, while the film that plays says what is on it. */
function still(v: FlightView, cut: Cut, which: 'title' | 'end'): string | null {
  const says = (c: Cut) => {
    const { from, to } = openerOf(c) ?? {};
    const { title, sub } = which === 'title' ? c.intro : c.outro;
    return JSON.stringify([title, sub ?? '', from, to]);
  };
  const [path, key] = v.screens[which]?.split('?') ?? [];
  return path && v.cut && says(v.cut) === says(cut) ? media(v.id, path, key) : null;
}
/** The route on its map. The film draws it moving; here it is a picture, or only its words until there is one. */
function TitlePage({ v, cut, seconds }: { v: FlightView; cut: Cut; seconds: number }) {
  const picture = still(v, cut, 'title');
  const instead = useNoPicture(v.id, 'map');
  const opener = openerOf(cut);
  const [first, second] = titleLines(cut.intro.title);
  return (
    <div
      className="title-page"
      style={{ opacity: Math.max(0, Math.min(1, (seconds - COMES_IN) / COMES_IN)) }}
    >
      {picture ? (
        <img
          alt={`${cut.intro.title}, over a map on which the aircraft flies the route`}
          src={picture}
        />
      ) : (
        <>
          <strong>
            {first}
            <br />
            {second}
          </strong>
          <span>{cut.intro.sub}</span>
          <span className="way">
            <b>{opener?.from.code || 'From'}</b>
            <i style={{ width: `${Math.max(0, Math.min(1, (seconds - 1.1) / 5)) * 100}%` }} />
            <b>{opener?.to.code || 'To'}</b>
          </span>
          <span>{instead}</span>
        </>
      )}
    </div>
  );
}
function EndPage({ v, cut }: { v: FlightView; cut: Cut }) {
  const picture = still(v, cut, 'end');
  const instead = useNoPicture(v.id, 'end screen');
  return picture ? (
    <img className="end-page" alt={`End screen: ${cut.outro.title}`} src={picture} />
  ) : (
    <div className="end-page words">
      <strong>{cut.outro.title}</strong>
      <span>{cut.outro.sub}</span>
      {instead && <span>{instead}</span>}
    </div>
  );
}
