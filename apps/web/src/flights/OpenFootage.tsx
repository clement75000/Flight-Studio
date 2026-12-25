import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { keys, post, queries } from '../shared/api';
import { size } from '../shared/format';
import { OpeningRoom } from '../storage/OpeningRoom';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';

interface Found {
  kind: 'session' | 'sim-pilot' | 'video';
  title: string;
  takes: { name: string; bytes: number }[];
}
const KIND = {
  session: 'A recorded session',
  'sim-pilot': 'A Sim-Pilot run',
  video: 'Video files',
};

export function OpenFootage({ close }: { close: () => void }) {
  const go = useNavigate();
  const [path, setPath] = useState('');
  const [title, setTitle] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const look = useMutation({
    mutationFn: () => post<Found>('/api/inspect', { path }),
    onSuccess: (f) => {
      setTitle(f.title);
      setChosen(f.takes.map((t) => t.name));
    },
  });
  const open = useMutation({
    mutationFn: () => post<{ id: string }>('/api/open', { path, takes: chosen, title }),
    onSuccess: async ({ id }) => {
      await queries.invalidateQueries({ queryKey: keys.flights });
      await go(`/flight/${encodeURIComponent(id)}`);
    },
  });
  const found = look.data;
  return (
    <Panel
      title="Open footage"
      aside={
        <Key look="quiet" onClick={close}>
          Close
        </Key>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (found) open.mutate();
          else look.mutate();
        }}
      >
        <Field
          label="Folder or video file"
          hint="A sim-session folder, a Sim-Pilot run, or any video. The originals are never changed."
        >
          <input
            value={path}
            onChange={(e) => {
              setPath(e.target.value);
              look.reset();
            }}
            placeholder="F:\Videos\my flight.mp4"
            required
            spellCheck={false}
          />
        </Field>
        {found && (
          <>
            <fieldset className="takes">
              <legend>{KIND[found.kind]}: choose what to bring</legend>
              {found.takes.map((t) => (
                <label key={t.name} className="tick">
                  <input
                    type="checkbox"
                    checked={chosen.includes(t.name)}
                    onChange={(e) => {
                      setChosen(
                        e.target.checked ? [...chosen, t.name] : chosen.filter((n) => n !== t.name),
                      );
                    }}
                  />
                  {t.name} <span className="quiet time">{size(t.bytes)}</span>
                </label>
              ))}
            </fieldset>
            <OpeningRoom path={path} takes={chosen} />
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
          </>
        )}
        {(look.error ?? open.error) && <Trouble>{errorText(look.error ?? open.error)}</Trouble>}
        <Key
          type="submit"
          look="main"
          disabled={look.isPending || open.isPending || (found && chosen.length === 0)}
        >
          {found ? 'Open' : 'Look'}
        </Key>
      </form>
    </Panel>
  );
}
