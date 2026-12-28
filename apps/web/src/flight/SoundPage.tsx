import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { EffectsView, FlightView, NarrationView, SoundView } from '@flight-studio/core';
import { blocks, call, flightUrl, isOn, keys, useAppState, useDo, useJob } from '../shared/api';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { errorText, SetUp, Trouble } from '../shared/ui';
import { useView } from './FlightFrame';
import { DoKey } from './KitKeys';
import { AddOwn, Compose, Fitting, Search, Suggest } from './MusicFrom';
import { tooShort } from './music';
import { MusicList } from './MusicList';
import { useDraft } from './draft';
import { EffectList } from './EffectList';
import { Ideas, Placing } from './EffectsFrom';
import { Script } from './Script';
import { OnPicture, Speak, Write } from './ScriptFrom';
import { Icon } from '../shared/Icon';

const PARTS = [
  { id: 'music', name: 'Music', icon: 'music' },
  { id: 'effects', name: 'Effects', icon: 'wave' },
  { id: 'narration', name: 'Narration', icon: 'mic' },
] as const;

/** What the film sounds like beyond the flight itself. Each part can be left out. */
export function SoundPage() {
  const v = useView();
  const [open, setOpen] = useTab(['music', 'effects', 'narration']);
  if (!v.cut)
    return (
      <div className="empty">
        <h2>Sound comes after the cut</h2>
        <p>Music, effects and narration follow the film: what it shows, and how long it lasts.</p>
        <Link className="key main" to={`/flight/${encodeURIComponent(v.id)}/cut`}>
          <Icon name="scissors" />
          Go to the cut
        </Link>
      </div>
    );
  return (
    <>
      <Tabs label="What to add" tabs={PARTS} open={open} onOpen={setOpen} />
      <Film v={v} />
      <TabPanel key={open} id={open}>
        {open === 'music' && <Music v={v} />}
        {open === 'effects' && <Heard v={v} />}
        {open === 'narration' && <Spoken v={v} />}
      </TabPanel>
    </>
  );
}

function Missing({ what, fix }: { what: string; fix: string }) {
  const check = useAppState().data?.tools.find((c) => c.setup === 'music');
  return (
    <Trouble>
      <strong>This needs one more thing on this PC</strong>
      <p>{what}</p>
      <p className="fix">{check?.fix ?? fix}</p>
      {check && <SetUp check={check} />}
    </Trouble>
  );
}

/** The music: ideas and places to get it from, and what there is to listen to and choose. */
function Music({ v }: { v: FlightView }) {
  const { data, error } = useQuery({
    queryKey: keys.sound(v.id),
    queryFn: () => call<SoundView>('GET', `${flightUrl(v.id)}/sound`),
    // A file dropped into the folder is there when the user comes back to the page.
    refetchOnWindowFocus: 'always',
  });
  const ask = useDo(v.id);
  const job = useJob(v.id);
  const busy = isOn(job) || ask.isPending;
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  if (!data) return null;
  return (
    <div className="two aside">
      <div className="stack">
        {data.missing && (
          <Missing
            what="You can listen and add files, but no music can be composed, found or mixed yet."
            fix={data.missing}
          />
        )}
        <MusicList v={v} sound={data} busy={busy} fitting={isOn(job) && job?.kind === 'music'} />
      </div>
      <aside className="cards">
        <AddOwn id={v.id} kind="own" />
        {data.use.length > 1 && (
          <Fitting id={v.id} waiting={data.waiting.length > 0} busy={busy || data.missing !== ''} />
        )}
        {/* The next step is open: an idea, then looking for it. With music there, the rest waits under its name. */}
        <Suggest
          brief={data.brief}
          open={!data.brief || data.tracks.length === 0}
          busy={busy}
          error={ask.error}
          ask={(text) => {
            ask.mutate({ kind: 'music', text });
          }}
        />
        <Search
          key={data.brief?.search.join() ?? ''}
          id={v.id}
          words={data.brief?.search ?? []}
          open={data.brief !== null && data.tracks.length === 0}
          busy={busy || data.missing !== ''}
        />
        <Compose id={v.id} brief={data.brief} busy={busy || data.missing !== ''} />
      </aside>
    </div>
  );
}

/** The effects: what Claude misses in the film, and the user's files that play in it. */
function Heard({ v }: { v: FlightView }) {
  const { data, error } = useQuery({
    queryKey: keys.effects(v.id),
    queryFn: () => call<EffectsView>('GET', `${flightUrl(v.id)}/effects`),
    // A file dropped into the folder is there when the user comes back to the page.
    refetchOnWindowFocus: 'always',
  });
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  return data ? <Effected key={v.id} v={v} saved={data} /> : null;
}
function Effected({ v, saved }: { v: FlightView; saved: EffectsView }) {
  const job = useJob(v.id);
  const busy = isOn(job);
  const edit = useDraft(v.id, 'effects', saved.effects);
  const { list, terms, left } = edit.value;
  const ours = saved.files.filter((f) => Object.hasOwn(terms, f.name));
  const waiting = ours.some(
    (f) => !Object.hasOwn(left, f.name) && !list.some((e) => e.file === f.name),
  );
  /** Nothing to show beside the ways to begin, so they take the page. */
  const none = saved.files.length + list.length === 0;
  return (
    <div className={none ? 'stack' : 'two aside'}>
      <div className="stack">
        {saved.missing && (
          <Missing
            what="You can add sounds, but they can’t be mixed into the film yet."
            fix={saved.missing}
          />
        )}
        <EffectList {...{ v, saved, edit, busy }} placing={busy && job?.kind === 'effects'} />
      </div>
      <aside className={`cards ${none ? 'forms' : ''}`}>
        <AddOwn id={v.id} kind="effects" />
        {ours.length > 0 && <Placing id={v.id} waiting={waiting} busy={busy} />}
        <Ideas id={v.id} again={list.length > 0} busy={busy} />
      </aside>
    </div>
  );
}

/** What a voice says over the film, and the words on the picture. */
function Spoken({ v }: { v: FlightView }) {
  const { data, error } = useQuery({
    queryKey: keys.narration(v.id),
    queryFn: () => call<NarrationView>('GET', `${flightUrl(v.id)}/narration`),
  });
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  return data ? <Narrated key={v.id} v={v} saved={data} /> : null;
}
function Narrated({ v, saved }: { v: FlightView; saved: NarrationView }) {
  const busy = isOn(useJob(v.id));
  const edit = useDraft(v.id, 'narration', saved.script);
  const n = { ...saved, script: edit.value };
  const written = n.script.lines.length > 0;
  const write = <Write key="write" id={v.id} n={n} busy={busy} />;
  return (
    <div className="two aside">
      <div className="stack">
        {n.missing && (
          <Missing
            what="You can write the narration, but no voice can speak it yet."
            fix={n.missing}
          />
        )}
        <Script v={v} n={saved} edit={edit} />
      </div>
      <aside className="cards">
        {/* The next step first: a script, then its voice. The keys keep what was typed when they change places. */}
        {!written && write}
        <Speak key="speak" id={v.id} n={saved} edit={edit} busy={busy} />
        <OnPicture key="words" n={saved} edit={edit} />
        {written && write}
      </aside>
    </div>
  );
}

/** Whether the film has what was chosen here, and the way to get there. */
function Film({ v }: { v: FlightView }) {
  const film = v.films[0];
  if (!film) return null;
  return (
    <div className="verdict" role="status">
      <p>
        {film.current
          ? tooShort(film) || 'The film is up to date with your choices.'
          : 'The film does not have your last changes yet. If the cut is the same, only the sound and the captions are made again.'}
      </p>
      {film.current ? (
        <Link className="key" to={`/flight/${encodeURIComponent(v.id)}/publish`}>
          <Icon name="play" />
          Watch the film
        </Link>
      ) : (
        <DoKey id={v.id} kind="render" again main />
      )}
    </div>
  );
}
