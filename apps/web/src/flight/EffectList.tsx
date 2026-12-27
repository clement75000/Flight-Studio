import type { Effect, EffectState, EffectsView, Effects, FlightView } from '@flight-studio/core';
import { media } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import type { Draft } from './draft';
import { Place, Seconds } from './Place';
import { WhoseIsIt } from './WhoseIsIt';
import { Words } from './Words';

const LOUD = [
  { gain: -6, name: 'Softer' },
  { gain: 0, name: 'As mixed' },
  { gain: 6, name: 'Louder' },
];
const STATE: Record<EffectState, string> = {
  playing: 'In the film',
  idea: 'An idea: it needs a sound',
  terms: 'Not in the film yet: say where the sound is from',
  gone: 'Not in the film: its file is no longer in the folder',
  clip: 'Not in the film: its clip is gone, or ends before it begins',
};

/** The effects, each with the sound the user gave it. Without one it is only an idea. */
export function EffectList({
  v,
  saved,
  edit,
}: {
  v: FlightView;
  saved: EffectsView;
  edit: Draft<Effects>;
}) {
  const { value, change, error } = edit;
  const set = (id: string, to: Partial<Effect>) => {
    change({ list: value.list.map((e) => (e.id === id ? { ...e, ...to } : e)) });
  };
  const add = () => {
    const last = Math.max(0, ...value.list.map((e) => Number(e.id.slice(1))));
    const at = { clip: v.cut?.clips[0]?.id ?? 'intro', after: 0, from: 0, seconds: null, gain: 0 };
    const id = `e${last + 1}`;
    const name = `Sound ${last + 1}`;
    change({
      list: [...value.list, { id, name, role: 'once', why: '', search: [], file: null, ...at }],
    });
  };
  return (
    <section className="stack" aria-labelledby="effects">
      <h2 id="effects">Sounds in the film</h2>
      {error && <Trouble>Your last change is not saved. {errorText(error)}</Trouble>}
      {value.list.length === 0 && (
        <p className="quiet">
          None. The film has the sound of the flight. Ask Claude what is missing, or add your own.
        </p>
      )}
      <ul className="script" aria-label="Sound effects">
        {value.list.map((e) => (
          <Row
            key={e.id}
            v={v}
            e={e}
            state={saved.states[e.id]}
            files={saved.files}
            terms={
              e.file !== null && Object.hasOwn(value.terms, e.file)
                ? value.terms[e.file]
                : undefined
            }
            set={(to) => {
              set(e.id, to);
            }}
            say={(terms) => {
              if (e.file !== null) change({ terms: { ...value.terms, [e.file]: terms } });
            }}
            remove={() => {
              change({ list: value.list.filter((x) => x.id !== e.id) });
            }}
          />
        ))}
      </ul>
      <Key icon="plus" onClick={add} disabled={value.list.length >= 30}>
        Add a sound
      </Key>
    </section>
  );
}

function Row({
  v,
  e,
  state,
  files,
  terms,
  set,
  say,
  remove,
}: {
  v: FlightView;
  e: Effect;
  state: EffectState | undefined;
  files: EffectsView['files'];
  terms: Effects['terms'][string] | undefined;
  set: (to: Partial<Effect>) => void;
  say: (t: Effects['terms'][string]) => void;
  remove: () => void;
}) {
  const file = files.find((f) => f.name === e.file);
  return (
    <li className="panel">
      <div className="row">
        <h3 className="grow wrap">{e.name}</h3>
        <Key icon="trash" look="quiet" aria-label={`Remove ${e.name}`} onClick={remove}>
          Remove
        </Key>
      </div>
      {e.why && <p>{e.why}</p>}
      {state && <p className="quiet">{STATE[state]}</p>}
      {e.file === null && e.search.length > 0 && (
        <>
          <p>
            <strong>Search for it with these words</strong> on the site you use, then add the file:
          </p>
          <Words words={e.search} />
        </>
      )}
      <label className="field">
        <span>Its sound</span>
        <select
          value={e.file ?? ''}
          onChange={(x) => {
            set({ file: x.target.value || null });
          }}
        >
          <option value="">{files.length ? 'None yet' : 'None yet: add a file first'}</option>
          {e.file !== null && !file && <option value={e.file}>{e.file} (gone)</option>}
          {files.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {file && (
        <>
          <audio
            controls
            preload="none"
            aria-label={`Listen to ${e.name}`}
            src={media(v.id, file.file, Math.round(file.at))}
          />
          <WhoseIsIt
            key={file.name}
            id={e.id}
            what="sound"
            now={{ licence: terms?.licence ?? null, credit: terms?.credit ?? '' }}
            open={!terms}
            busy={false}
            save={say}
          />
          <div className="script-place">
            <label className="field grow">
              <span>How it plays</span>
              <select
                value={e.role}
                onChange={(x) => {
                  set({ role: x.target.value === 'background' ? 'background' : 'once' });
                }}
              >
                <option value="once">Once</option>
                <option value="background">Quietly, under the clip</option>
              </select>
            </label>
            <label className="field">
              <span>How loud</span>
              <select
                value={e.gain}
                onChange={(x) => {
                  set({ gain: Number(x.target.value) });
                }}
              >
                {LOUD.map((l) => (
                  <option key={l.gain} value={l.gain}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="script-place">
            <Place v={v} clip={e.clip} after={e.after} set={set} />
          </div>
          <div className="script-place">
            <Seconds
              label="Skip at its start"
              value={e.from}
              max={3600}
              set={(from) => {
                set({ from: from ?? 0 });
              }}
            />
            <Seconds
              label="Lasts, in seconds"
              value={e.seconds}
              max={600}
              empty={e.role === 'once' ? 'All of it' : 'The clip'}
              set={(seconds) => {
                set({ seconds });
              }}
            />
          </div>
        </>
      )}
    </li>
  );
}
