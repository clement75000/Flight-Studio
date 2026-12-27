import { Fragment, useId } from 'react';
import { useTheme, type Choice, type Theme } from './theme';
import { Panel } from './ui';

const SAYS: Record<Choice, { name: string; text: string }> = {
  system: { name: 'System', text: 'Follows this device' },
  suite: { name: 'Suite', text: 'Neutral grey, as in a grading room' },
  night: { name: 'Night', text: 'Darker, for flying in a dark room' },
  light: { name: 'Light', text: 'For a bright room' },
  contrast: { name: 'High contrast', text: 'Black and white, with clear edges' },
  bluehour: { name: 'Blue hour', text: 'Deep blue, as just after sunset' },
  cockpit: { name: 'Cockpit', text: 'The turquoise of old flight decks' },
  taxiway: { name: 'Taxiway', text: 'A field at night, with green lights' },
  dusk: { name: 'Dusk', text: 'Dark violet, with lilac' },
  sky: { name: 'Sky', text: 'Light blue, for a bright room' },
  dawn: { name: 'Dawn', text: 'Light mauve, for a bright room' },
};
const GROUPS: { name: string; choices: Choice[] }[] = [
  {
    name: 'Neutral, to judge the colours of your film',
    choices: ['system', 'suite', 'night', 'light', 'contrast'],
  },
  {
    name: 'Coloured',
    choices: ['bluehour', 'cockpit', 'taxiway', 'dusk', 'sky', 'dawn'],
  },
];

/** The room in small, in a theme's own colours. */
const Preview = ({ theme }: { theme: Theme }) => (
  <span className="mini" data-theme={theme}>
    <span className="mini-bar" />
    <span className="mini-room">
      <span className="mini-screen" />
      <span className="mini-panel">
        <i />
        <i />
        <b />
      </span>
    </span>
  </span>
);

/** Every theme with a preview. Choosing one shows it at once, on this device only. */
export function ThemePicker() {
  const { choice, choose } = useTheme();
  const name = useId();
  return (
    <fieldset className="themes">
      <legend className="only-spoken">Theme</legend>
      {GROUPS.map((g) => (
        <Fragment key={g.name}>
          <h3>{g.name}</h3>
          {g.choices.map((c) => (
            <label key={c} className={c === choice ? 'on' : ''}>
              <span className="minis" aria-hidden="true">
                {c === 'system' ? (
                  <>
                    <Preview theme="light" />
                    <Preview theme="suite" />
                  </>
                ) : (
                  <Preview theme={c} />
                )}
              </span>
              <span className="theme-name">
                <input
                  type="radio"
                  name={name}
                  value={c}
                  checked={c === choice}
                  onChange={() => {
                    choose(c);
                  }}
                />
                <span>
                  <strong>{SAYS[c].name}</strong>
                  <small>{SAYS[c].text}</small>
                </span>
              </span>
            </label>
          ))}
        </Fragment>
      ))}
      <p className="forced-note">
        Your device uses its own contrast colours now. They replace the theme you choose here.
      </p>
    </fieldset>
  );
}

export const AppearancePanel = () => (
  <Panel icon="palette" title="Appearance" id="appearance" className="appearance">
    <p className="quiet">Applies at once, on this device only. The picture stays on black.</p>
    <ThemePicker />
  </Panel>
);
