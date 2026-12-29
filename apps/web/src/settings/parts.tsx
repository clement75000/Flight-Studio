import { Link } from 'react-router';
import { MOST_THUMBNAILS, STYLE_TEXT } from '@flight-studio/core';
import { Choice } from '../shared/Choice';
import { Field, Panel } from '../shared/ui';
import { Usual } from '../usage/Usual';
import type { Saved } from './draft';
import { LANDING } from './landing';
import { Abilities } from './Abilities';
import { Thinking } from './Thinking';
import { Icon } from '../shared/Icon';

export interface PartProps {
  s: Saved;
  put: <K extends keyof Saved>(k: K, v: Saved[K]) => void;
}

const VIDEOS = [
  ['film', 'The film'],
  ['highlight', 'The highlight'],
  ['short', 'Each Short'],
] as const;

export const ClaudePart = ({ s, put }: PartProps) => (
  <>
    <Panel id="landing">
      <Choice
        className="one"
        legend="When you land"
        name="landing"
        options={LANDING}
        value={s.landing}
        choose={(v) => {
          put('landing', v);
        }}
      />
      <label className="tick">
        <input
          type="checkbox"
          checked={s.charts && s.landing !== 'nothing' && s.may.web !== 'off'}
          disabled={s.landing === 'nothing' || s.may.web === 'off'}
          onChange={(e) => {
            put('charts', e.target.checked);
          }}
        />
        <span>
          <strong>Find the charts of the flight first</strong>
          <span className="quiet">
            The official ones, from gate to gate, with your route drawn on them. They go into the
            first cut.{s.may.web === 'off' && ' This needs the web, which is off for Claude.'}
          </span>
        </span>
      </label>
      <Usual
        of={[
          { kind: 'Charts', name: 'Charts' },
          { kind: 'First cut', name: 'First cut' },
          { kind: 'Critic', name: 'Critic' },
        ]}
        first="Charts, a cut and a critic each use Claude."
      />
    </Panel>
    <Panel icon="chat" title="How Claude works for you" id="claude">
      <Field
        label="Your house style"
        hint="How your films should feel. Claude reads it before every cut, note and critique."
      >
        <textarea
          rows={4}
          maxLength={STYLE_TEXT}
          value={s.style}
          onChange={(e) => {
            put('style', e.target.value);
          }}
          placeholder="Short taxi, whole landings. Titles in few words."
        />
      </Field>
      <Thinking s={s} put={put} />
    </Panel>
    <Abilities s={s} put={put} />
    <Panel icon="upload" title="Thumbnails in a publish kit" id="thumbnails">
      <p className="quiet">
        How many Claude makes to choose from. Each one costs a little more. Used from the next kit
        on: those you have stay as they are.
      </p>
      <div className="fields">
        {VIDEOS.map(([of, label]) => (
          <Field key={of} label={label}>
            <select
              value={s.thumbnails[of]}
              onChange={(e) => {
                put('thumbnails', { ...s.thumbnails, [of]: Number(e.target.value) });
              }}
            >
              {Array.from({ length: MOST_THUMBNAILS }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
    </Panel>
    <Panel icon="gauge" title="Spending" id="spending">
      <div className="fields">
        <Field
          label="Most one request may cost, in dollars"
          hint="Empty: no limit. A request that reaches it stops, and what it used still counts."
        >
          <input
            type="number"
            inputMode="decimal"
            min={0.05}
            max={1000}
            step="any"
            value={s.cap ?? ''}
            onChange={(e) => {
              put('cap', e.target.value === '' ? null : Number(e.target.value));
            }}
          />
        </Field>
        <Field
          label="Tell me when a month passes, in dollars"
          hint="Empty: never. It only tells you, and stops nothing."
        >
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={100_000}
            step="any"
            value={s.monthly ?? ''}
            onChange={(e) => {
              put('monthly', e.target.value === '' ? null : Number(e.target.value));
            }}
          />
        </Field>
      </div>
      <Link className="key" to="/usage">
        <Icon name="bars" />
        See what Claude used
      </Link>
    </Panel>
  </>
);

export const FoldersPart = ({ s, put, onPc }: PartProps & { onPc: boolean }) => (
  <Panel icon="folder" title="Folders" id="folders">
    {!onPc && <p className="quiet">Folders are changed on the PC itself.</p>}
    <Field
      label="Flights folder"
      hint="Where new flights go. Choosing another moves nothing: the flights in this one stay there, and show again when you choose it again."
    >
      <input
        disabled={!onPc}
        value={s.library}
        onChange={(e) => {
          put('library', e.target.value);
        }}
        required
        spellCheck={false}
      />
    </Field>
    <Field label="Remote Cockpit folder" hint="Only needed to film the app too.">
      <input
        disabled={!onPc}
        value={s.remoteCockpit}
        onChange={(e) => {
          put('remoteCockpit', e.target.value);
        }}
        spellCheck={false}
      />
    </Field>
    <Link className="key" to="/storage">
      <Icon name="disk" />
      See what your flights take
    </Link>
  </Panel>
);

const MONITORS = [
  'First',
  'Second',
  'Third',
  'Fourth',
  'Fifth',
  'Sixth',
  'Seventh',
  'Eighth',
  'Ninth',
];

export const RecordingPart = ({ s, put }: PartProps) => (
  <Panel icon="record" title="Recording" id="recording">
    <p className="quiet">
      Used from the next recording on. A short test on the Record page tells if they are right.
    </p>
    <div className="fields">
      <Field
        label="Monitor the game is on"
        hint="If the test shows another screen, try the next one."
      >
        <select
          value={s.monitor}
          onChange={(e) => {
            put('monitor', Number(e.target.value));
          }}
        >
          {MONITORS.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Sound device" hint="Part of the name of the device you hear the game on.">
        <input
          value={s.audioDevice}
          onChange={(e) => {
            put('audioDevice', e.target.value);
          }}
        />
      </Field>
      <Field
        label="Capture method"
        hint="The whole screen also films what covers the game, such as a notice."
      >
        <select
          value={s.capture}
          onChange={(e) => {
            put('capture', e.target.value === 'gfxcapture' ? 'gfxcapture' : 'ddagrab');
          }}
        >
          <option value="ddagrab">Whole screen (recommended)</option>
          <option value="gfxcapture">Game window only (new)</option>
        </select>
      </Field>
      <Field
        label="Position of the Remote Cockpit window"
        hint="Left and top in pixels, such as 1920,0. Empty: placed for you."
      >
        <input
          value={s.appWindow}
          pattern="(-?\d+,-?\d+)?"
          title="Two whole numbers with a comma between them, such as 1920,0"
          onChange={(e) => {
            put('appWindow', e.target.value);
          }}
        />
      </Field>
    </div>
  </Panel>
);
