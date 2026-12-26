import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CutFound } from '@flight-studio/core';
import { keys, post, queries, useOnPc } from '../shared/api';
import { clock, size } from '../shared/format';
import { OpeningRoom } from '../storage/OpeningRoom';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';

interface Found {
  kind: 'session' | 'sim-pilot' | 'video';
  title: string;
  takes: { name: string; bytes: number }[];
  cut: CutFound | null;
  trouble: string;
  films: string[];
}
const KIND = {
  session: 'A recorded session',
  'sim-pilot': 'A Sim-Pilot run',
  video: 'Video files',
};

export function OpenFootage({ close }: { close: () => void }) {
  const go = useNavigate();
  const onPc = useOnPc();
  const form = useRef<HTMLFormElement>(null);
  const [path, setPath] = useState('');
  const [title, setTitle] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [withCut, setWithCut] = useState(true);
  const look = useMutation({
    mutationFn: () => post<Found>('/api/inspect', { path }),
    onSuccess: (f) => {
      setTitle(f.title);
      setChosen(f.takes.map((t) => t.name));
    },
  });
  const open = useMutation({
    mutationFn: () =>
      post<{ id: string }>('/api/open', { path, takes: chosen, title, cut: withCut }),
    onSuccess: async ({ id }) => {
      await queries.invalidateQueries({ queryKey: keys.flights });
      await go(`/flight/${encodeURIComponent(id)}`);
    },
  });
  useEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);
  const found = look.data;
  const error = look.error ?? open.error;
  const takes = found?.takes ?? [];
  const all = chosen.length === takes.length;
  const bytes = takes.reduce((n, t) => n + (chosen.includes(t.name) ? t.bytes : 0), 0);
  return (
    <Panel
      className="open-footage"
      title="Open footage"
      aside={
        <Key look="quiet" onClick={close}>
          Close
        </Key>
      }
    >
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          if (found) open.mutate();
          else look.mutate();
        }}
      >
        <Field
          label={onPc ? 'Folder or video file' : 'Folder or video file on the PC'}
          hint="A sim-session folder, a Sim-Pilot run, or any video. The originals are never changed."
        >
          <input
            value={path}
            onChange={(e) => {
              setPath(e.target.value);
              look.reset();
              open.reset();
            }}
            placeholder="F:\Videos\my flight.mp4"
            required
            spellCheck={false}
          />
        </Field>
        {found && (
          <div className="two">
            <div className="stack">
              <fieldset className="takes">
                <legend>{KIND[found.kind]}: choose what to bring</legend>
                {takes.length > 3 && (
                  <Key
                    look="quiet"
                    onClick={() => {
                      setChosen(all ? [] : takes.map((t) => t.name));
                    }}
                  >
                    {all ? 'Choose none' : `Choose all ${takes.length}`}
                  </Key>
                )}
                <div className="takes-list">
                  {takes.map((t) => (
                    <label key={t.name} className="tick">
                      <input
                        type="checkbox"
                        checked={chosen.includes(t.name)}
                        onChange={(e) => {
                          setChosen(
                            e.target.checked
                              ? [...chosen, t.name]
                              : chosen.filter((n) => n !== t.name),
                          );
                        }}
                      />
                      <span className="grow wrap">{t.name}</span>
                      <span className="quiet time">{size(t.bytes)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {found.cut && (
                <label className="tick">
                  <input
                    type="checkbox"
                    checked={withCut}
                    onChange={(e) => {
                      setWithCut(e.target.checked);
                    }}
                  />
                  <span>
                    Bring its cut too: {found.cut.clips} {found.cut.clips === 1 ? 'clip' : 'clips'},{' '}
                    {clock(found.cut.seconds)}
                  </span>
                </label>
              )}
              {found.trouble && <p>{found.trouble} The footage can still be opened.</p>}
              {found.films.length > 0 && (
                <p className="quiet wrap">
                  Finished films in that folder stay there: {found.films.join(', ')}.
                </p>
              )}
            </div>
            <div className="stack">
              <Field label="Name of the flight">
                <input
                  value={title}
                  maxLength={80}
                  onChange={(e) => {
                    setTitle(e.target.value);
                  }}
                  required
                />
              </Field>
              <p role="status">
                {chosen.length
                  ? `${chosen.length} of ${takes.length} chosen, ${size(bytes)}.`
                  : 'Choose at least one to open.'}
              </p>
              <OpeningRoom path={path} takes={chosen} cut={withCut && found.cut !== null} />
              {error && <Trouble>{errorText(error)}</Trouble>}
              <Key type="submit" look="main" disabled={open.isPending || chosen.length === 0}>
                {open.isPending ? 'Opening' : 'Open'}
              </Key>
            </div>
          </div>
        )}
        {!found && error && <Trouble>{errorText(error)}</Trouble>}
        {!found && (
          <Key type="submit" look="main" disabled={look.isPending}>
            {look.isPending ? 'Looking' : 'Look'}
          </Key>
        )}
      </form>
    </Panel>
  );
}
