import { useSyncExternalStore } from 'react';

/** The themes, as `data-theme` in theme.css. */
export const THEMES = [
  'suite',
  'night',
  'light',
  'contrast',
  'bluehour',
  'cockpit',
  'taxiway',
  'dusk',
  'sky',
  'dawn',
] as const;
export type Theme = (typeof THEMES)[number];
export const CHOICES = ['system', ...THEMES] as const;
export type Choice = (typeof CHOICES)[number];

export const STORED = 'flight-studio.theme';
const LIGHT = '(prefers-color-scheme: light)';
const MORE = '(prefers-contrast: more)';

export const readChoice = (stored: string | null): Choice =>
  CHOICES.find((c) => c === stored) ?? 'suite';
/** What a choice shows on a device that answers media queries so. public/theme.js does the same before the first paint. */
export const themeOf = (choice: Choice, asks: (query: string) => boolean): Theme =>
  choice !== 'system' ? choice : asks(MORE) ? 'contrast' : asks(LIGHT) ? 'light' : 'suite';

// Kept on this device, not in the settings: a phone in the cockpit and a PC may want different themes.
let choice: Choice | null = null;
const current = (): Choice => {
  if (choice === null)
    try {
      choice = readChoice(localStorage.getItem(STORED));
    } catch {
      choice = 'suite';
    }
  return choice;
};
const asks = (query: string) => matchMedia(query).matches;
const shown = (): Theme => themeOf(current(), asks);

const listeners = new Set<() => void>();
const apply = () => {
  document.documentElement.dataset['theme'] = shown();
  for (const tell of listeners) tell();
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

/** Follows the device's own setting and the other open pages. Called once, when the page starts. */
export function startTheme(): void {
  apply();
  for (const query of [LIGHT, MORE]) matchMedia(query).addEventListener('change', apply);
  addEventListener('storage', (e) => {
    if (e.key !== STORED && e.key !== null) return;
    choice = readChoice(e.newValue);
    apply();
  });
}

/** Shows a theme at once, and keeps it for this device. */
export function chooseTheme(next: Choice): void {
  choice = next;
  try {
    localStorage.setItem(STORED, next);
  } catch {
    // Storage is switched off: it lasts until the page is closed.
  }
  apply();
}

/** The choice, and the theme it shows now. Any button or menu may use it. */
export function useTheme(): { choice: Choice; theme: Theme; choose: (next: Choice) => void } {
  return {
    choice: useSyncExternalStore(subscribe, current),
    theme: useSyncExternalStore(subscribe, shown),
    choose: chooseTheme,
  };
}
