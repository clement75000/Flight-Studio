import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  notShown,
  type Cut,
  type FlightView,
  type OriginCut,
  type Problem,
} from '@flight-studio/core';
import { call, flightUrl, keys, post, queries } from '../shared/api';
import { clock } from '../shared/format';
import { errorText, Key, Panel, Trouble } from '../shared/ui';
import { useEditor } from './editor';
import { clipName } from './names';
import { showClip } from './review';
import { useSideTab } from './Side';

export const useOrigin = (v: FlightView) =>
  useQuery({
    queryKey: [...keys.flight(v.id), 'origin-cut'],
    queryFn: () => call<OriginCut>('GET', `${flightUrl(v.id)}/origin-cut`),
    enabled: v.origin !== null,
  }).data;

/** Asks the server to change the cut, over the version this page has. */
const useAct = (v: FlightView) =>
  useMutation({
    mutationFn: async ({ to, ...more }: { to: '' | '/back' | '/seen'; replace?: boolean }) => {
      const editor = useEditor.getState();
      if (!(await editor.flush({ id: v.id })))
        throw new Error('Your last change is not saved yet. Open the cut and save it first.');
      editor.expectAnother();
      const now = queries.getQueryData<FlightView>(keys.flight(v.id)) ?? v;
      return post(`${flightUrl(v.id)}/origin-cut${to}`, { revision: now.revision, ...more });
    },
    onSettled: () =>
      Promise.all(
        [keys.flight(v.id), keys.flights, keys.state].map((queryKey) =>
          queries.invalidateQueries({ queryKey }),
        ),
      ),
  });

/** The key that asked is gone: the keyboard goes on from the answer that changes nothing. */
const toFocus = (key: HTMLButtonElement | null) => key?.focus();

/** The folder this flight came from holds a cut: offers it. */
export function OriginOffer({ v }: { v: FlightView }) {
  const origin = useOrigin(v);
  const act = useAct(v);
  const [asking, setAsking] = useState(false);
  if (!origin?.offer)
    return origin?.trouble ? (
      <Panel title="A cut made elsewhere">
        <p>{origin.trouble}</p>
      </Panel>
    ) : null;
  const { clips, seconds, again } = origin.offer;
  const bring = () => {
    act.mutate({ to: '', replace: v.cut !== null }, { onSuccess: () => setAsking(false) });
  };
  return (
    <Panel title="A cut made elsewhere">
      <p>
        {again
          ? 'The cut in the folder this flight came from was changed since you brought it in'
          : 'The folder this flight came from has a cut'}
        : {clips} {clips === 1 ? 'clip' : 'clips'}, <span className="time">{clock(seconds)}</span>.
      </p>
      {act.error && <Trouble>{errorText(act.error)}</Trouble>}
      {asking ? (
        <>
          <p>
            It takes the place of the cut you have here. Yours is kept, and you can put it back.
          </p>
          <div className="row wrap">
            <Key disabled={act.isPending} onClick={bring}>
              Replace my cut
            </Key>
            <Key
              ref={toFocus}
              onClick={() => {
                setAsking(false);
              }}
            >
              Keep mine
            </Key>
          </div>
        </>
      ) : (
        <Key
          {...(v.cut ? {} : { look: 'main' as const })}
          disabled={act.isPending}
          onClick={() => {
            if (v.cut) setAsking(true);
            else bring();
          }}
        >
          Bring in that cut
        </Key>
      )}
    </Panel>
  );
}

/** What didn't come along with a cut, and what there is to mend. Stays until it is closed. */
export function BroughtNote({
  v,
  cut,
  problems,
}: {
  v: FlightView;
  cut: Cut;
  problems: readonly Problem[];
}) {
  const origin = useOrigin(v);
  const act = useAct(v);
  // What has to be mended is mended there.
  const [, openTab] = useSideTab();
  const setMore = useEditor((s) => s.setMore);
  const b = origin?.brought;
  if (!b || b.seen) return null;
  const refused = b.engine && b.revision === v.revision ? b.engine : '';
  const facts = notShown(cut);
  const todo = problems.length;
  return (
    <section className="origin-note" aria-label="The cut you brought in">
      <details>
        <summary>
          <span>
            <strong>This cut was made elsewhere.</strong>{' '}
            {todo
              ? `${todo} ${todo === 1 ? 'thing' : 'things'} to mend before it can be rendered.`
              : refused
                ? 'The edit engine refuses it for now.'
                : b.changed.length
                  ? 'Not everything came along.'
                  : 'All of it came along.'}
          </span>
        </summary>
        <div className="origin-list">
          {todo > 0 && (
            <>
              <h3>To mend</h3>
              <ul>
                {problems.map((x, i) => {
                  const clip = cut.clips.find((c) => c.id === x.clip);
                  const id = clip?.id ?? (x.text.startsWith('Outro') ? 'outro' : 'intro');
                  return (
                    <li key={i}>
                      {clip &&
                        !x.text.startsWith(clip.title ?? clip.phase ?? '\n') &&
                        `${clipName(v, clip)}: `}
                      {x.text}
                      <Key
                        look="quiet"
                        aria-label={`Show the clip: ${x.text}`}
                        onClick={() => {
                          showClip(id);
                          openTab('clip');
                          setMore(true);
                        }}
                      >
                        Show
                      </Key>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {!todo && refused && (
            <>
              <h3>What the edit engine says</h3>
              <p className="lines">{refused}</p>
            </>
          )}
          {b.changed.length > 0 && (
            <>
              <h3>Changed or left out</h3>
              <ul>
                {b.changed.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </>
          )}
          {facts.length > 0 && (
            <>
              <h3>Good to know</h3>
              <ul>
                {facts.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </details>
      <div className="row wrap">
        {b.before && (
          <Key
            disabled={act.isPending}
            onClick={() => {
              act.mutate({ to: '/back' });
            }}
          >
            Put my cut back
          </Key>
        )}
        <Key
          disabled={act.isPending}
          onClick={() => {
            act.mutate({ to: '/seen' });
          }}
        >
          Close this note
        </Key>
      </div>
      {act.error && <Trouble>{errorText(act.error)}</Trouble>}
    </section>
  );
}
