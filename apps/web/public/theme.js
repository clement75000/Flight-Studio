/* global document, matchMedia */
// Sets the chosen theme before the first paint. A file of its own: the page's security policy allows no script
// inside the page. The rules are those of src/shared/theme.ts, and theme.test.ts keeps the two equal.
(() => {
  let choice = null;
  try {
    choice = localStorage.getItem('flight-studio.theme');
  } catch {
    // Storage is switched off: the default.
  }
  const asks = (query) => matchMedia(query).matches;
  document.documentElement.dataset.theme =
    choice === 'system'
      ? asks('(prefers-contrast: more)')
        ? 'contrast'
        : asks('(prefers-color-scheme: light)')
          ? 'light'
          : 'suite'
      : ['night', 'light', 'contrast'].includes(choice)
        ? choice
        : 'suite';
})();
