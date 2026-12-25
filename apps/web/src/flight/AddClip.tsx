import { useState } from 'react';
import { insertAfter, nextId, type Clip, type FlightView } from '@flight-studio/core';
import { clock } from '../shared/format';
import { Key, Panel } from '../shared/ui';
import { useEditor } from './editor';
import type { Player } from './player';

/** Looking at raw footage: choose a stretch and put it after the selected clip. */
export function AddClip({
  v,
  p,
  at,
}: {
  v: FlightView;
  p: Player;
  at: { seg: string; at: number };
}) {
  const { edit, select, selected } = useEditor();
  const [from, setFrom] = useState(at.at);
  const [to, setTo] = useState<number | null>(null);
  const length = v.takes.find((t) => t.seg === at.seg)?.seconds ?? 0;
  const end = to !== null && to > from + 1 ? to : Math.min(length, from + 8);
  const near = v.moments
    .filter((m) => m.seg === at.seg && m.t1 > at.at - 3 && m.t0 < at.at + 3)
    .slice(0, 4);
  const add = () => {
    let id = '';
    edit((c) => {
      id = nextId(c);
      const clip: Clip = {
        id,
        seg: at.seg,
        in: Math.round(from * 10) / 10,
        out: Math.round(end * 10) / 10,
      };
      return insertAfter(
        c,
        clip,
        selected === 'intro'
          ? null
          : selected === 'outro'
            ? (c.clips.at(-1)?.id ?? null)
            : selected,
      );
    });
    select(id);
    p.show({ kind: 'film', at: 0 });
  };
  return (
    <Panel
      title="Raw footage"
      className="inspector"
      aside={
        <Key
          look="quiet"
          onClick={() => {
            p.show({ kind: 'film', at: 0 });
          }}
        >
          Back to the film
        </Key>
      }
    >
      <p>
        Find a moment on the flight below, set where the new clip starts and ends, then add it after
        the selected clip.
      </p>
      {near.map((m) => (
        <p key={m.id} className="quiet">
          {m.title}
          {m.detail && `, ${m.detail}`}
        </p>
      ))}
      <div className="row">
        <Key
          onClick={() => {
            setFrom(at.at);
          }}
        >
          Start here
        </Key>
        <Key
          onClick={() => {
            setTo(at.at);
          }}
        >
          End here
        </Key>
      </div>
      <p className="time">
        {clock(from, true)} to {clock(end, true)}
      </p>
      <Key look="main" disabled={end - from < 1} onClick={add}>
        Add this clip
      </Key>
    </Panel>
  );
}
