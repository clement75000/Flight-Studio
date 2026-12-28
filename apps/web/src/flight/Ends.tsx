import {
  endingOf,
  openerOf,
  shotsOf,
  type Cut,
  type FlightView,
  type ShotRange,
} from '@flight-studio/core';
import { isOn, useDo, useJob } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import { useEditor } from './editor';
import type { Player } from './player';
import { showClip } from './review';

type End = 'intro' | 'outro';
/** What is said of an opening or an ending that has several shots, in place of its edges. */
export const shotsIn = (cut: Cut, end: End): string => {
  const n = shotsOf(cut, end).length;
  const shots = n === 1 ? '1 shot' : `${n} shots`;
  return end === 'intro' ? `${shots}, then the route on a map` : `${shots} on the end screen`;
};

/** The shots of the opening or the end screen, and the way to have them. */
export function Ends({ v, cut, end, p }: { v: FlightView; cut: Cut; end: End; p: Player }) {
  const edit = useEditor((s) => s.edit);
  const shots = shotsOf(cut, end);
  const put = (list: readonly ShotRange[]) => {
    edit((c) => {
      const screen = end === 'intro' ? openerOf(c) : endingOf(c);
      return screen ? { ...c, [end]: { ...c[end], screen: { ...screen, shots: list } } } : c;
    });
    // It is shorter now, and the place in the film may belong to the next clip.
    showClip(end);
  };
  const placed = p.placed.find((x) => x.id === end);
  return (
    <>
      {shots.length > 0 && (
        <ol className="shots" aria-label={end === 'intro' ? 'Shots of the opening' : 'Last shots'}>
          {shots.map((s, i) => (
            <li key={`${i} ${s.seg} ${s.in}`} className="row">
              <Key
                look="quiet"
                className="grow"
                aria-label={`Show shot ${i + 1}`}
                onClick={() => {
                  const part = placed?.parts[i];
                  p.pause();
                  if (part) p.show({ kind: 'film', at: (part.from + part.to) / 2 });
                }}
              >
                Shot {i + 1}
                <span className="quiet time">{clock(s.in, true)}</span>
              </Key>
              <Key
                look="quiet"
                aria-label={`Move shot ${i + 1} earlier`}
                disabled={i === 0}
                onClick={() => {
                  put([
                    ...shots.slice(0, i - 1),
                    s,
                    ...shots.slice(i - 1, i),
                    ...shots.slice(i + 1),
                  ]);
                }}
              >
                Earlier
              </Key>
              <Key
                look="quiet"
                aria-label={`Remove shot ${i + 1}`}
                disabled={shots.length === 1}
                onClick={() => {
                  put(shots.filter((_, n) => n !== i));
                }}
              >
                Remove
              </Key>
            </li>
          ))}
        </ol>
      )}
      <Choose v={v} again={shots.length > 0} />
      {shots.length > 0 && (
        <Key
          onClick={() => {
            edit((c) => {
              const { screen: _screen, ...plain } = c[end];
              return { ...c, [end]: plain };
            });
            showClip(end);
          }}
        >
          Use one plain shot
        </Key>
      )}
      {end === 'intro' && v.takes.some((t) => t.hasApp) && (
        <label className="tick">
          <input
            type="checkbox"
            checked={cut.logo === true}
            onChange={(e) => {
              const logo = e.target.checked;
              edit((c) => ({ ...c, logo }));
            }}
          />
          <span>Show the app’s logo in the film</span>
        </label>
      )}
    </>
  );
}

/** Claude chooses the shots for both: they are looked for together. */
function Choose({ v, again }: { v: FlightView; again: boolean }) {
  const ask = useDo(v.id);
  const busy = isOn(useJob(v.id, 'opener'));
  const flush = useEditor((s) => s.flush);
  if (v.noOpener) return <p className="quiet">{v.noOpener}</p>;
  return (
    <>
      {!again && (
        <p className="quiet">
          Claude can choose the best shots of the flight for an opening, followed by the route on a
          map, and for an end screen.
        </p>
      )}
      <Key
        icon="film"
        disabled={busy || ask.isPending}
        onClick={() => {
          // Its answer goes into the cut as it is saved.
          void flush().then(() => {
            ask.mutate({ kind: 'opener' });
          });
        }}
      >
        {busy
          ? 'Claude is choosing shots'
          : again
            ? 'Choose other shots'
            : 'Add an opening and an end screen'}
      </Key>
      <Usual of={[{ kind: 'Opening' }]} />
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
    </>
  );
}
