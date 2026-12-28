import type { Effect, EffectState, EffectsView, Effects, FlightView } from '@flight-studio/core';
import { media } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import type { Draft } from './draft';
import { nameIn } from './names';
import { WhoseIsIt } from './WhoseIsIt';
import { Words } from './Words';

const LOUD = [
  { gain: -6, name: 'Softer' },
  { gain: 0, name: 'As mixed' },
  { gain: 6, name: 'Louder' },
];
const STATE: Record<Exclude<EffectState, 'idea'>, string> = {
  playing: 'In the film',
  some: 'In the film, except where its clip has changed',
  terms: 'Not in the film yet: say where the sound is from',
  gone: 'Not in the film: its file is no longer in the folder',
  clip: 'Not in the film: its clips have changed. Have your sounds placed again.',
};

/** Where Claude laid it, in words. */
function where(v: FlightView, e: Effect): string {
  if (e.role === 'film') return 'Quietly, under the whole film';
  const { cut } = v;
  if (!cut) return '';
  const on = [...new Set(e.places.map((p) => nameIn(v, cut, p.clip)))].join(', ');
  if (e.role === 'background') return `Quietly, under: ${on}`;
  const times = e.places.length;
  return `${times === 1 ? 'Once' : `${times} times`}, in: ${on}`;
}

/** The user's sounds and where they play, and what is still to be found. Nothing here asks where: Claude chooses. */
export function EffectList({
  v,
  saved,
  edit,
  placing,
}: {
  v: FlightView;
  saved: EffectsView;
  edit: Draft<Effects>;
  /** Claude is at work on the sounds. */
  placing: boolean;
}) {
  const { value, change, error } = edit;
  const { list, terms, left } = value;
  const used = list.filter((e) => e.file !== null);
  const ideas = list.filter((e) => e.file === null);
  const loose = saved.files.filter((f) => !used.some((e) => e.file === f.name));
  const say = (file: string) => (t: Effects['terms'][string]) => {
    change({ terms: { ...terms, [file]: t } });
  };
  const termsOf = (file: string) => (Object.hasOwn(terms, file) ? terms[file] : undefined);
  const without = (file: string) =>
    Object.fromEntries(Object.entries(left).filter(([name]) => name !== file));
  return (
    <section className="stack" aria-labelledby="effects">
      <h2 id="effects">Sounds in the film</h2>
      {error && <Trouble>Your last change is not saved. {errorText(error)}</Trouble>}
      {used.length + loose.length === 0 && (
        <p className="quiet">
          None. The film has the sound of the flight. Add sounds, and they are cut and placed for
          you, or ask Claude what is missing.
        </p>
      )}
      <ul className="script" aria-label="Your sounds">
        {loose.map((f) => (
          <li key={f.name} className="panel">
            <h3 className="wrap">{f.name}</h3>
            <p className="quiet">
              {!termsOf(f.name)
                ? STATE.terms
                : Object.hasOwn(left, f.name)
                  ? `Not in the film: ${left[f.name] ?? ''}`
                  : placing
                    ? 'Claude is finding its place in the film'
                    : 'Not placed in the film yet'}
            </p>
            <Listen
              v={v}
              file={f}
              name={f.name}
              terms={termsOf(f.name)}
              say={say(f.name)}
              id={f.name}
            />
            {Object.hasOwn(left, f.name) && (
              <div className="row">
                <Key
                  icon="plus"
                  aria-label={`Use ${f.name} in the film`}
                  onClick={() => {
                    change({ left: without(f.name) });
                  }}
                >
                  Use it in the film
                </Key>
              </div>
            )}
          </li>
        ))}
        {used.map((e) => {
          const name = e.file ?? '';
          const file = saved.files.find((f) => f.name === name);
          const state = saved.states[e.id];
          return (
            <li key={e.id} className="panel">
              <div className="row">
                <h3 className="grow wrap">{e.name}</h3>
                <Key
                  icon="close"
                  look="quiet"
                  aria-label={`Leave out ${e.name}`}
                  title="Takes it out of the film. The file stays."
                  onClick={() => {
                    change({
                      list: list.filter((x) => x.id !== e.id),
                      ...(file ? { left: { ...left, [name]: 'You left it out.' } } : {}),
                    });
                  }}
                >
                  Leave out
                </Key>
              </div>
              {e.why && <p>{e.why}</p>}
              {state && state !== 'idea' && <p className="quiet">{STATE[state]}</p>}
              <p className="quiet">{where(v, e)}</p>
              {file && (
                <>
                  <Listen
                    v={v}
                    file={file}
                    name={e.name}
                    terms={termsOf(name)}
                    say={say(name)}
                    id={e.id}
                  />
                  <label className="field">
                    <span>How loud</span>
                    <select
                      value={e.gain}
                      onChange={(x) => {
                        const gain = Number(x.target.value);
                        change({ list: list.map((o) => (o.id === e.id ? { ...o, gain } : o)) });
                      }}
                    >
                      {!LOUD.some((l) => l.gain === e.gain) && (
                        <option value={e.gain}>As Claude set it</option>
                      )}
                      {LOUD.map((l) => (
                        <option key={l.gain} value={l.gain}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {ideas.length > 0 && (
        <>
          <h2 id="wanted">Sounds to look for</h2>
          <p>
            Search with these words on the site you use, then add the file. It is cut and placed for
            you.
          </p>
          <ul className="script" aria-labelledby="wanted">
            {ideas.map((e) => (
              <li key={e.id} className="panel">
                <div className="row">
                  <h3 className="grow wrap">{e.name}</h3>
                  <Key
                    icon="trash"
                    look="quiet"
                    aria-label={`Remove ${e.name}`}
                    onClick={() => {
                      change({ list: list.filter((x) => x.id !== e.id) });
                    }}
                  >
                    Remove
                  </Key>
                </div>
                {e.why && <p>{e.why}</p>}
                {e.search.length > 0 && <Words words={e.search} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Listen({
  v,
  file,
  name,
  terms,
  say,
  id,
}: {
  v: FlightView;
  file: EffectsView['files'][number];
  name: string;
  terms: Effects['terms'][string] | undefined;
  say: (t: Effects['terms'][string]) => void;
  id: string;
}) {
  return (
    <>
      <audio
        controls
        preload="none"
        aria-label={`Listen to ${name}`}
        src={media(v.id, file.file, Math.round(file.at))}
      />
      <WhoseIsIt
        key={terms ? 'said' : 'asked'}
        id={id}
        what="sound"
        now={{ licence: terms?.licence ?? null, credit: terms?.credit ?? '' }}
        open={!terms}
        busy={false}
        save={say}
      />
    </>
  );
}
