import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { FlightView, SoundView } from '@flight-studio/core';
import { blocks, call, flightUrl, isOn, keys, useDo, useJob } from '../shared/api';
import { errorText, Trouble } from '../shared/ui';
import { useView } from './FlightFrame';
import { DoKey } from './KitKeys';
import { AddOwn, Compose, Search, Suggest } from './MusicFrom';
import { tooShort } from './music';
import { MusicList } from './MusicList';

/** The music of the film: ideas and places to get it from, and what there is to listen to and choose. */
export function MusicPage() {
  const v = useView();
  const { data, error } = useQuery({
    queryKey: keys.sound(v.id),
    queryFn: () => call<SoundView>('GET', `${flightUrl(v.id)}/sound`),
    // A file dropped into the folder is there when the user comes back to the page.
    refetchOnWindowFocus: 'always',
  });
  const ask = useDo(v.id);
  const busy = isOn(useJob(v.id)) || ask.isPending;
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  if (!data) return null;
  if (!v.cut)
    return (
      <div className="empty">
        <h2>Music comes after the cut</h2>
        <p>It follows the film: where it is calm, where it opens up, and how long it lasts.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          Go to the cut
        </Link>
      </div>
    );
  return (
    <div className="two aside">
      <div className="stack">
        {data.missing && (
          <Trouble>
            <strong>Music needs one more thing on this PC</strong>
            <p>You can listen and add files, but no music can be composed, found or mixed yet.</p>
            <p className="fix">{data.missing}</p>
          </Trouble>
        )}
        <MusicList v={v} sound={data} />
        <Film v={v} chosen={data.music !== null} />
      </div>
      <aside className="stack">
        <Suggest
          brief={data.brief}
          busy={busy}
          error={ask.error}
          ask={(text) => {
            ask.mutate({ kind: 'music', text });
          }}
        />
        <AddOwn id={v.id} />
        <Search
          key={data.brief?.search.join() ?? ''}
          id={v.id}
          words={data.brief?.search ?? []}
          busy={busy || data.missing !== ''}
        />
        <Compose id={v.id} brief={data.brief} busy={busy || data.missing !== ''} />
      </aside>
    </div>
  );
}

/** The next step, once there is something to hear: the film with this music, or without. */
function Film({ v, chosen }: { v: FlightView; chosen: boolean }) {
  const film = v.films[0];
  if (film?.current)
    return (
      <div className="verdict" role="status">
        <p>
          {tooShort(film) ||
            (chosen ? 'The film has this music.' : 'The film has its own sound only.')}
        </p>
        <Link className="key" to={`/flight/${encodeURIComponent(v.id)}/publish`}>
          Watch the film
        </Link>
      </div>
    );
  if (!film && !chosen) return null;
  return (
    <div className="verdict">
      <p>
        {chosen
          ? 'Render the film to hear it with this music. If the cut has not changed, only the sound is made again.'
          : 'The film on the Publish page is not up to date with your choices.'}
      </p>
      <DoKey id={v.id} kind="render" again={film !== undefined} main />
    </div>
  );
}
