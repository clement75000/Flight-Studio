import { FORMAT, newFormatId, type Format } from '@flight-studio/core';
import { Fold } from '../shared/Fold';
import { Field, Key, Panel } from '../shared/ui';
import type { PartProps } from './parts';

export function FormatsPart({ s, put }: PartProps) {
  const change = (id: string, to: Partial<Format>) => {
    put(
      'formats',
      s.formats.map((f) => (f.id === id ? { ...f, ...to } : f)),
    );
  };
  return (
    <Panel icon="film" title="Your formats" id="formats">
      <p className="quiet">
        Kinds of film you make again and again. Choose one when you record or ask for a cut, and
        Claude keeps to it. Films you made already stay as they are.
      </p>
      {s.formats.length > 0 && (
        <div className="cards forms formats">
          {s.formats.map((f, i) => (
            <fieldset key={f.id} className="format">
              <legend className="only-spoken">{f.name || `Format ${i + 1}`}</legend>
              <Fold
                title={f.name || 'New format'}
                says={f.text.split('\n')[0] ?? ''}
                open={!f.name.trim() || !f.text.trim()}
              >
                <Field label="Name">
                  <input
                    required
                    pattern=".*\S.*"
                    title="A few words"
                    maxLength={FORMAT.name}
                    value={f.name}
                    onChange={(e) => {
                      change(f.id, { name: e.target.value });
                    }}
                  />
                </Field>
                <Field label="What such a film is like">
                  <textarea
                    required
                    rows={5}
                    maxLength={FORMAT.text}
                    value={f.text}
                    onChange={(e) => {
                      change(f.id, { text: e.target.value });
                    }}
                  />
                </Field>
                <div className="row">
                  <Key
                    look="quiet"
                    className="flush"
                    aria-label={`Remove ${f.name || `format ${i + 1}`}`}
                    onClick={() => {
                      put(
                        'formats',
                        s.formats.filter((x) => x.id !== f.id),
                      );
                    }}
                  >
                    Remove
                  </Key>
                </div>
              </Fold>
            </fieldset>
          ))}
        </div>
      )}
      <Key
        disabled={s.formats.length >= FORMAT.most}
        onClick={() => {
          put('formats', [...s.formats, { id: newFormatId(), name: '', text: '' }]);
        }}
      >
        Add a format
      </Key>
    </Panel>
  );
}
