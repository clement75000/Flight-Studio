import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  CHART_NAMES,
  clipWith,
  placeCharts,
  shownFile,
  cameraOf,
  takeOff,
  type Chart,
  type ChartKind,
  type ChartsView,
  type FlightView,
} from '@flight-studio/core';
import {
  blocks,
  call,
  flightUrl,
  isOn,
  keys,
  media,
  queries,
  sendFile,
  useDo,
  useJob,
} from '../shared/api';
import { Fold } from '../shared/Fold';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { FlownForm } from './FlownForm';
import { FoxCharts } from './FoxCharts';
import {
  addedWords,
  ENDS,
  missingOn,
  nextWork,
  pictureOn,
  placedWords,
  ready,
  stateOf,
  waiting,
  whyNone,
} from './charts';
import { useEditor } from './editor';
import { useView } from './FlightFrame';
import { nameIn } from './names';

export function ChartsPage() {
  const v = useView();
  const { data, error } = useQuery({
    queryKey: keys.charts(v.id),
    queryFn: () => call<ChartsView>('GET', `${flightUrl(v.id)}/charts`),
    // Files put in the flight's folder are seen while the page is open.
    refetchInterval: 5000,
  });
  const sync = useEditor((s) => s.sync);
  useEffect(() => {
    // Charts go into the cut as it is being edited, so that it is one step to undo.
    sync(v);
  }, [sync, v]);
  if (blocks(error, data)) return <Trouble>{errorText(error)}</Trouble>;
  return data ? <Charts v={v} data={data} /> : null;
}

const useAdd = (id: string) =>
  useMutation({
    mutationFn: ({ file, kind, instead = '' }: { file: File; kind: ChartKind; instead?: string }) =>
      sendFile(
        `${flightUrl(id)}/charts?${new URLSearchParams({ name: file.name, kind, instead }).toString()}`,
        file,
      ),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.flight(id) }),
  });

/** The charts of the flight from gate to gate, and what they were looked for with. */
function Charts({ v, data }: { v: FlightView; data: ChartsView }) {
  const [said, setSaid] = useState('');
  const [open, setOpen] = useTab(['departure', 'arrival']);
  const { cut, edit } = useEditor();
  const now = cut?.now ?? null;
  const ask = useDo(v.id);
  const last = useJob(v.id, 'charts');
  const busy = isOn(useJob(v.id)) || ask.isPending;
  const footage = v.takes.length > 0 && v.takes.every((t) => t.ready);
  const work = nextWork(data);
  const wait = now ? waiting(now, data.list) : [];
  const put = () => {
    if (!now) return;
    const r = placeCharts(now, ready(data.list), { camera: cameraOf(v.takes), best: v.best });
    if (r.placed.length) edit(() => r.cut);
    setSaid(placedWords(data.list, r.placed, r.left));
  };
  const find = () => {
    setSaid('');
    ask.mutate({ kind: 'charts' });
  };
  return (
    <div className="two aside">
      <section className="stack" aria-label="Charts of this flight">
        {data.unable && (
          <Trouble>
            <strong>Charts can’t be found on this PC yet</strong>
            <p className="fix">{data.unable}</p>
          </Trouble>
        )}
        <div className="row">
          <h2 className="grow">From gate to gate</h2>
          {work && (
            <Key
              icon="search"
              look="main"
              disabled={busy || !footage || data.unable !== ''}
              onClick={find}
            >
              {work}
            </Key>
          )}
          {wait.length > 0 && (
            <Key icon="film" {...(work ? {} : { look: 'main' as const })} onClick={put}>
              Put {wait.length === 1 ? 'it' : `all ${wait.length}`} in the film
            </Key>
          )}
        </div>
        {!footage && <p className="quiet">Charts can be looked for once the footage is ready.</p>}
        {data.added.length > 0 && <p>{addedWords(data.added, isOn(last))}</p>}
        <p role="status" className={said ? '' : 'only-spoken'}>
          {said}
        </p>
        {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
        {last?.state === 'failed' && work && !busy && (
          <Trouble>
            <strong>The last search did not work</strong>
            <p className="lines">{last.error}</p>
          </Trouble>
        )}
        <Tabs
          label="Charts"
          tabs={ENDS.map((e) => ({
            id: e.id,
            name: e.name,
            icon: e.id === 'departure' ? 'takeoff' : 'land',
            needs: missingOn(data, e.kinds),
          }))}
          open={open}
          onOpen={setOpen}
        />
        {ENDS.map((e) => (
          <TabPanel key={e.id} id={e.id} open={e.id === open}>
            <ol className="charts">
              {e.kinds.map((kind) => (
                <Kind
                  key={kind}
                  v={v}
                  kind={kind}
                  data={data}
                  busy={busy || data.unable !== ''}
                  where={(c) => {
                    const clip = now && clipWith(now, c);
                    return now && clip ? { clip, name: nameIn(v, now, clip) } : null;
                  }}
                  off={(clip) => {
                    edit((c) => takeOff(c, clip));
                    setSaid('Taken out of the film. The chart stays here.');
                  }}
                />
              ))}
            </ol>
          </TabPanel>
        ))}
        {data.passed.length > 0 && (
          <Fold
            title="Files that were not used"
            says={data.passed.length === 1 ? '1 file' : `${data.passed.length} files`}
          >
            <ul className="stack">
              {data.passed.map((p) => (
                <li key={p.file} className="wrap">
                  <strong>{p.file.split('/').at(-1)}</strong>
                  <p className="quiet wrap">{p.why}</p>
                </li>
              ))}
            </ul>
          </Fold>
        )}
        <p className="quiet wrap">
          You can also save charts in the folder assets/charts of this flight. Claude sees which
          ones they are and draws your route on them.
        </p>
      </section>
      <aside className="cards">
        <FlownForm
          key={JSON.stringify(data.flown)}
          id={v.id}
          data={data}
          busy={busy}
          able={footage && data.unable === ''}
          find={find}
        />
        <FoxCharts id={v.id} />
        <Usual of={[{ kind: 'Charts' }]} first="Finding and drawing charts uses Claude." />
        <p className="quiet">
          For flight simulation only. These charts are not for real navigation.
        </p>
      </aside>
    </div>
  );
}

interface Place {
  readonly clip: string;
  readonly name: string;
}
function Kind({
  v,
  kind,
  data,
  busy,
  where,
  off,
}: {
  v: FlightView;
  kind: ChartKind;
  data: ChartsView;
  busy: boolean;
  where: (c: Chart) => Place | null;
  off: (clip: string) => void;
}) {
  const add = useAdd(v.id);
  const list = data.list.filter((c) => c.kind === kind);
  return (
    <li className="stack">
      <h3>{CHART_NAMES[kind]}</h3>
      {list.length === 0 && (
        <div className="empty">
          <p className="wrap">{whyNone(data, kind)}</p>
          <Pick
            name={`Add a file: ${CHART_NAMES[kind]}`}
            busy={busy || add.isPending}
            take={(file) => {
              add.mutate({ file, kind });
            }}
          >
            {add.isPending ? 'Adding' : 'Add a file'}
          </Pick>
        </div>
      )}
      {list.map((c) => (
        <Card
          key={c.id}
          v={v}
          c={c}
          busy={busy}
          adding={add.isPending}
          at={where(c)}
          off={off}
          replace={(file) => {
            add.mutate({ file, kind, instead: c.id });
          }}
        />
      ))}
      {add.error && <Trouble>It was not added. {errorText(add.error)}</Trouble>}
    </li>
  );
}

function Card({
  v,
  c,
  busy,
  adding,
  at,
  off,
  replace,
}: {
  v: FlightView;
  c: Chart;
  busy: boolean;
  adding: boolean;
  at: Place | null;
  off: (clip: string) => void;
  replace: (f: File) => void;
}) {
  const remove = useMutation({
    mutationFn: () => call('DELETE', `${flightUrl(v.id)}/charts/${c.id}`),
    onSuccess: () => {
      if (at) off(at.clip);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.flight(v.id) }),
  });
  const picture = media(v.id, shownFile(c) ?? c.picture);
  const name = CHART_NAMES[c.kind];
  return (
    <article className="panel chart">
      <a href={picture} target="_blank" rel="noreferrer" aria-label={`See it large: ${c.title}`}>
        <img src={picture} alt="" loading="lazy" />
      </a>
      <div className="stack">
        <div>
          <strong className="wrap">{c.title}</strong>
          <p className="quiet wrap">{c.by === 'own' ? 'Your file' : c.source}</p>
          {c.page && (
            <a className="published" href={c.page} target="_blank" rel="noreferrer">
              Where it is published
            </a>
          )}
        </div>
        <p>
          {stateOf(c)} {at && `In the film on “${at.name}”.`}
        </p>
        <div className="row">
          {at && (
            <Key
              onClick={() => {
                off(at.clip);
              }}
              aria-label={`Take out of the film: ${name}`}
            >
              Take out of the film
            </Key>
          )}
          <Pick name={`Replace: ${name}`} busy={busy || adding} take={replace}>
            {adding ? 'Adding' : 'Replace'}
          </Pick>
          <Key
            icon="trash"
            look="quiet"
            disabled={busy || remove.isPending}
            aria-label={`Remove: ${name}`}
            onClick={() => {
              remove.mutate();
            }}
          >
            Remove
          </Key>
        </div>
        {remove.error && <Trouble>It was not removed. {errorText(remove.error)}</Trouble>}
      </div>
    </article>
  );
}

/** A key that asks for a file. */
function Pick({
  name,
  busy,
  take,
  children,
}: {
  name: string;
  busy: boolean;
  take: (f: File) => void;
  children: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,.png,.jpg,.jpeg"
        aria-label={`File for ${name}`}
        onChange={(e) => {
          const [f] = e.target.files ?? [];
          if (f) take(f);
          e.target.value = '';
        }}
      />
      <Key disabled={busy} aria-label={name} onClick={() => input.current?.click()}>
        {children}
      </Key>
    </>
  );
}

/** In the cutting room: the chart over the selected clip. */
export function ChartOn({ v, clip }: { v: FlightView; clip: string }) {
  const { cut, edit } = useEditor();
  const c = cut?.now.clips.find((x) => x.id === clip);
  const has = c?.['still'] !== undefined;
  const { data } = useQuery({
    queryKey: keys.charts(v.id),
    queryFn: () => call<ChartsView>('GET', `${flightUrl(v.id)}/charts`),
    enabled: has,
  });
  const on = c && data ? pictureOn(c, data.list) : null;
  if (!on) return null;
  return (
    <div className="chart-on">
      <img src={media(v.id, on.file)} alt="" />
      <div className="grow">
        <strong className="wrap">{on.name}</strong>
        <p className="quiet">The film shows it over this clip.</p>
        <div className="row">
          <Key
            onClick={() => {
              edit((x) => takeOff(x, clip));
            }}
          >
            Take it off
          </Key>
          <Link className="key quiet" to={`/flight/${encodeURIComponent(v.id)}/charts`}>
            All charts
          </Link>
        </div>
      </div>
    </div>
  );
}
