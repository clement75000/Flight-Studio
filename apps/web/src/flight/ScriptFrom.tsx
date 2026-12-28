import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  LINE_TEXT,
  VOICES,
  type Job,
  type Narration,
  type NarrationView,
  type QuoteView,
  type Voice,
} from '@flight-studio/core';
import { flightUrl, keys, post, queries, useDo } from '../shared/api';
import { Fold } from '../shared/Fold';
import { clock } from '../shared/format';
import { errorText, Field, Key, Panel, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';
import type { Draft } from './draft';

export function Write({ id, n, busy }: { id: string; n: NarrationView; busy: boolean }) {
  const [text, setText] = useState('');
  const ask = useDo(id);
  const again = n.script.lines.length > 0;
  return (
    <Fold panel as="h2" icon="pen" title="A script by Claude" open={!again}>
      <p>
        {again
          ? 'Claude can write another one. Yours stays until you take the new one.'
          : 'Claude writes a few short lines that fit your cut. You change them as you like.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate({ kind: 'narrate', text });
        }}
      >
        <Field label="What should it be like? You can leave this empty">
          <input
            value={text}
            maxLength={500}
            placeholder="Few words, in French"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Key
          icon="chat"
          type="submit"
          {...(again ? {} : { look: 'main' as const })}
          disabled={busy || ask.isPending}
        >
          {again ? 'Write another script' : 'Write a script'}
        </Key>
      </form>
      {ask.error && <Trouble>{errorText(ask.error)}</Trouble>}
      <Usual of={[{ kind: 'Narration' }]} />
    </Fold>
  );
}

const VOICE_LIST = Object.keys(VOICES) as Voice[];
/** Who speaks, and the one button that sends the words away. */
export function Speak({
  id,
  n,
  edit,
  busy,
}: {
  id: string;
  n: NarrationView;
  edit: Draft<Narration>;
  busy: boolean;
}) {
  const { value, change } = edit;
  const speak = useMutation({
    mutationFn: () => post<Job>(`${flightUrl(id)}/voice`),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.state }),
  });
  const written = value.lines.filter((l) => l.text);
  const waiting = written.filter((l) => !n.lines.find((x) => x.id === l.id)?.file).length;
  return (
    <Panel icon="mic" title="The voice">
      <Field label="Who speaks" hint={VOICES[value.voice].text}>
        <select
          value={value.voice}
          onChange={(e) => {
            const voice = VOICE_LIST.find((x) => x === e.target.value);
            if (voice) change({ voice });
          }}
        >
          {VOICE_LIST.map((x) => (
            <option key={x} value={x}>
              {VOICES[x].name}
            </option>
          ))}
        </select>
      </Field>
      <p className="quiet">
        Microsoft’s online voices speak it, so the text of these lines is sent to Microsoft when you
        press the button. Nothing else is.
      </p>
      <Key
        icon="mic"
        {...(waiting ? { look: 'main' as const } : {})}
        disabled={busy || speak.isPending || !waiting || n.missing !== ''}
        onClick={() => {
          speak.mutate();
        }}
      >
        {waiting || !written.length ? 'Make the voice' : 'Every line has its voice'}
      </Key>
      {speak.error && <Trouble>{errorText(speak.error)}</Trouble>}
      <label className="tick">
        <input
          type="checkbox"
          checked={value.on}
          disabled={!written.length}
          onChange={(e) => {
            change({ on: e.target.checked });
          }}
        />
        <span>
          <strong>Use the narration in the film</strong>
        </span>
      </label>
    </Panel>
  );
}

/** All that is written on the picture for what is said: the narration's words, and those of the flight itself. */
export function OnPicture({ n, edit }: { n: NarrationView; edit: Draft<Narration> }) {
  const { value, change } = edit;
  return (
    <Panel icon="screen" title="Words on the picture">
      <label className="tick">
        <input
          type="checkbox"
          checked={value.captions}
          disabled={!value.lines.some((l) => l.text)}
          onChange={(e) => {
            change({ captions: e.target.checked });
          }}
        />
        <span>
          <strong>Show the narration’s words</strong>
          <span className="quiet">
            Without this, they are still in a subtitle file beside the film.
          </span>
        </span>
      </label>
      {n.quotes.length > 0 && (
        <Fold
          title="Spoken in the flight"
          says={`${value.quotes.length || 'none'} of ${n.quotes.length} shown`}
        >
          <p className="quiet">
            Choose what to show. These words were written down by a program: listen, and correct
            them first.
          </p>
          <ul className="quotes" aria-label="Spoken in the flight">
            {n.quotes.map((q) => (
              <Quote key={`${q.seg} ${q.t0}`} edit={edit} q={q} />
            ))}
          </ul>
        </Fold>
      )}
    </Panel>
  );
}
/** A transcript is often wrong, so its words are checked before they show. */
function Quote({ edit, q }: { edit: Draft<Narration>; q: QuoteView }) {
  const { value, change } = edit;
  const is = (x: { seg: string; t0: number }) => x.seg === q.seg && x.t0 === q.t0;
  const shown = value.quotes.find(is);
  const [text, setText] = useState(shown?.text ?? q.heard);
  const keep = (words: string | null) => {
    const others = value.quotes.filter((x) => !is(x));
    change({
      quotes: words
        ? [...others, { seg: q.seg, t0: q.t0, text: words.slice(0, LINE_TEXT) }]
        : others,
    });
  };
  return (
    <li>
      <label className="tick">
        <input
          type="checkbox"
          checked={shown !== undefined}
          onChange={(e) => {
            keep(e.target.checked ? text.trim() || q.heard : null);
          }}
        />
        <span className="grow wrap">{text}</span>
        <span className="quiet time">{clock(q.at)}</span>
      </label>
      {shown && (
        <Field label="The words to show">
          <input
            value={text}
            maxLength={LINE_TEXT}
            onChange={(e) => {
              setText(e.target.value);
            }}
            onBlur={() => {
              if (text.trim() && text.trim() !== shown.text) keep(text.trim());
              else if (!text.trim()) setText(shown.text);
            }}
          />
        </Field>
      )}
    </li>
  );
}
