import { Link } from 'react-router';
import type { FlightView, KitVideo } from '@flight-studio/core';
import { blocks, isOn, media, useJob, useKit, useSeen } from '../shared/api';
import { size } from '../shared/format';
import { errorText, Panel, Trouble } from '../shared/ui';
import { useView } from './FlightFrame';
import { Kit } from './Kit';
import { kitIsFor, leftOut } from './kit-videos';
import { DoKey, KitCost } from './KitKeys';
import { tooShort } from './music';
import { FileKey } from './PostList';
import { Subtitles } from './Subtitles';
import { Icon } from '../shared/Icon';

/** First the film, then its kit, then a desk to post from. */
export function PublishPage() {
  const v = useView();
  const { data: kit, error } = useKit(v.id);
  const job = useJob(v.id);
  // While Claude writes, the folder holds half a kit.
  const making = job?.kind === 'publish' && isOn(job);
  if (blocks(error, kit)) return <Trouble>{errorText(error)}</Trouble>;
  if (!kit) return null;
  if (kit.pieces.length && !making) return <Kit v={v} kit={kit} />;
  if (!v.cut)
    return (
      <div className="empty">
        <h2>The film needs a cut first</h2>
        <p>When you are happy with the cut, render it here and get what you need to post it.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          <Icon name="scissors" />
          Go to the cut
        </Link>
      </div>
    );
  return <Making v={v} videos={kit.videos} making={making} />;
}

function Making({
  v,
  videos,
  making,
}: {
  v: FlightView;
  videos: readonly KitVideo[];
  making: boolean;
}) {
  const film = v.films[0];
  useSeen(v, film !== undefined);
  return (
    <div className={`two aside ${film ? 'first-kit' : ''}`}>
      {film ? (
        <video
          className="screen"
          controls
          aria-label="The film"
          src={media(v.id, film.file, Math.round(film.at))}
        />
      ) : (
        <div className="empty film-place">
          <h2>Render the film to see it here</h2>
          <p>The render makes the finished video in full quality, with its titles and chapters.</p>
          <DoKey id={v.id} kind="render" main />
        </div>
      )}
      <aside className="cards">
        {film && (
          <Panel
            icon="film"
            title="The film"
            aside={<span className="quiet time">{size(film.bytes)}</span>}
          >
            <p>
              {film.current
                ? 'This is your latest cut.'
                : 'You changed the cut or the sound since this render. Render it again before you go on.'}
            </p>
            {tooShort(film) && <p>{tooShort(film)}</p>}
            <div className="row">
              <DoKey id={v.id} kind="render" again main={!film.current} />
              <FileKey id={v.id} path={film.file} at={film.at} name="the film" />
            </div>
            {film.subtitles && <Subtitles id={v.id} file={film.subtitles} at={film.at} />}
          </Panel>
        )}
        <Panel icon="upload" title={film ? 'Publish kit' : 'Then, the publish kit'}>
          <p>
            Claude makes thumbnails, titles, a description and tags for each video you have made:
            the film, the highlight and the Shorts. You post them yourself: the studio never uploads
            anything.
          </p>
          {film && !making && <p>{kitIsFor(videos)}</p>}
          {!making && leftOut(videos) && <p>{leftOut(videos)}</p>}
          {making && <p>Claude is making it now. You can leave this page, it goes on.</p>}
          {film && !making && (
            <>
              <DoKey id={v.id} kind="publish" main={film.current} />
              <KitCost />
            </>
          )}
        </Panel>
      </aside>
    </div>
  );
}
