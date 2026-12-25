import './appearance.css';
import { useId } from 'react';
import { CHOICES, useTheme, type Choice, type Theme } from './theme';
import { Panel } from './ui';

const SAYS: Record<Choice, { name: string; text: string }> = {
  system: { name: 'System', text: 'Follows this device' },
  suite: { name: 'Suite', text: 'Neutral grey, as in a grading room' },
  night: { name: 'Night', text: 'Darker, for flying in a dark room' },
  light: { name: 'Light', text: 'For a bright room' },
  contrast: { name: 'High contrast', text: 'Black and white, with clear edges' },
};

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
      <legend>Theme</legend>
      {CHOICES.map((c) => (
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
      <p className="forced-note">
        Your device uses its own contrast colours now. They replace the theme you choose here.
      </p>
    </fieldset>
  );
}

export const AppearancePanel = () => (
  <Panel title="Appearance" className="appearance">
    <p className="quiet">Applies at once, on this device only. The picture stays on black.</p>
    <ThemePicker />
  </Panel>
);

/** The same, folded away: for the phone or tablet. */
export const AppearanceFold = () => (
  <details className="appearance-fold">
    <summary>Appearance</summary>
    <ThemePicker />
  </details>
);
