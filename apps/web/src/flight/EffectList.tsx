import { useMemo } from 'react';
import type { Effect, EffectState, EffectsView, Effects, FlightView } from '@flight-studio/core';
import { clock } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import type { Draft } from './draft';
import { Lane, NewSound, SoundRow, type Owned } from './EffectRow';
import { useRemoveOwn } from './own';
import { filmOf, sorted, where } from './sounds';
import { Words } from './Words';

const LOUD = [
  { gain: -6, name: 'Softer' },
  { gain: 0, name: 'As mixed' },
  { gain: 6, name: 'Louder' },
];
const WRONG: Partial<Record<EffectState, string>> = {
  some: 'One of its clips has changed, so it is not heard there.',
  terms: 'Say where the sound is from, under More.',
  gone: 'Its file is no longer in the folder. Add it again, or leave it out.',
  clip: 'Its clips have changed. Have your sounds placed again.',
};

/** The user's sounds and where they play, and what is still to be found. Nothing here asks where: Claude chooses. */
export function EffectList({
  v,
  saved,
  edit,
  busy,
  placing,
}: {
  v: FlightView;
  saved: EffectsView;
  edit: Draft<Effects>;
  /** The flight has work that may need these files. */
  busy: boolean;
  /** Claude is at work on the sounds. */
  placing: boolean;
}) {
  const { value, change, error } = edit;
  const { list, terms, left } = value;
  const remove = useRemoveOwn(v.id);
  const film = useMemo(() => filmOf(v), [v]);
  const { asking, heard, silent, loose, ideas } = sorted(value, saved);
  const own = (file: EffectsView['files'][number]): Owned => ({
    ...{ v, file },
    terms: Object.hasOwn(terms, file.name) ? terms[file.name] : undefined,
    say: (t) => {
      change({ terms: { ...terms, [file.name]: t } });
    },
    remove: () => {
      remove.mutate(`effects/${file.name}`);
    },
    removing: remove.isPending && remove.variables === `effects/${file.name}`,
    busy: busy || remove.isPending,
  });
  const row = (e: Effect, plays: boolean) => {
    const file = saved.files.find((f) => f.name === e.file);
    const wrong = WRONG[saved.states[e.id] ?? 'playing'];
    return (
      <SoundRow
        key={e.id}
        name={e.name}
        own={file ? own(file) : null}
        {...(wrong ? { wrong } : {})}
        text={plays ? where(v, e, film) : ''}
        why={e.why}
        line={plays && <Lane of={e} film={film} />}
        loud={
          file && (
            <Loud
              gain={e.gain}
              set={(gain) => {
                change({ list: list.map((o) => (o.id === e.id ? { ...o, gain } : o)) });
              }}
            />
          )
        }
        act={
          <Key
            icon="close"
            look="quiet"
            aria-label={`Leave out ${e.name}`}
            title="Takes it out of the film. The file stays."
            onClick={() => {
              change({
                list: list.filter((x) => x.id !== e.id),
                ...(file ? { left: { ...left, [file.name]: 'You left it out.' } } : {}),
              });
            }}
          >
            Leave out
          </Key>
        }
      />
    );
  };
  return (
    <div className="stack sounds">
      {error && <Trouble>Your last change is not saved. {errorText(error)}</Trouble>}
      {remove.error && <Trouble>It was not removed. {errorText(remove.error)}</Trouble>}
      {asking.length > 0 && (
        <>
          <h2 id="new-sounds">{asking.length === 1 ? 'A new sound' : 'New sounds'}</h2>
          <ul aria-labelledby="new-sounds">
            {asking.map((f) => (
              <NewSound key={f.name} {...own(f)} />
            ))}
          </ul>
        </>
      )}
      <div className="row sounds-head">
        <h2 id="effects">In the film</h2>
        <a className="key" href="#your-sounds">
          Add sounds
        </a>
      </div>
      {heard.length > 0 ? (
        <>
          <p className="quiet">
            Each line is your film, up to its end at {clock(film.at(-1)?.to ?? 0)}. The bars show
            where the sound is heard.
          </p>
          <ul aria-labelledby="effects">{heard.map((e) => row(e, true))}</ul>
        </>
      ) : (
        <p className="quiet">
          Only the sound of the flight. Add sounds, and they are cut and placed for you, or ask
          Claude what is missing.
        </p>
      )}
      {silent.length + loose.length > 0 && (
        <>
          <h2 id="silent">Not in the film</h2>
          <ul aria-labelledby="silent">
            {silent.map((e) => row(e, false))}
            {loose.map((f) => {
              const out = Object.hasOwn(left, f.name);
              return (
                <SoundRow
                  key={f.name}
                  name={f.name}
                  own={own(f)}
                  text={
                    out
                      ? (left[f.name] ?? '')
                      : placing
                        ? 'Claude is finding its place in the film'
                        : 'Not placed in the film yet'
                  }
                  act={
                    out && (
                      <Key
                        icon="plus"
                        aria-label={`Use it in the film: ${f.name}`}
                        onClick={() => {
                          change({
                            left: Object.fromEntries(
                              Object.entries(left).filter(([name]) => name !== f.name),
                            ),
                          });
                        }}
                      >
                        Use it in the film
                      </Key>
                    )
                  }
                />
              );
            })}
          </ul>
        </>
      )}
      {ideas.length > 0 && (
        <>
          <h2 id="wanted">Sounds to look for</h2>
          <p>
            Search with these words on the site you use, then add the file. It is cut and placed for
            you.
          </p>
          <ul className="cards" aria-labelledby="wanted">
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
      <p role="status" className="only-spoken">
        {remove.isSuccess ? 'Moved to the Recycle Bin' : ''}
      </p>
    </div>
  );
}

const Loud = ({ gain, set }: { gain: number; set: (gain: number) => void }) => (
  <label className="sound-loud">
    <span>How loud</span>
    <select
      value={gain}
      onChange={(x) => {
        set(Number(x.target.value));
      }}
    >
      {!LOUD.some((l) => l.gain === gain) && <option value={gain}>By Claude</option>}
      {LOUD.map((l) => (
        <option key={l.gain} value={l.gain}>
          {l.name}
        </option>
      ))}
    </select>
  </label>
);
