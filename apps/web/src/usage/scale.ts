/** Round marks for an axis from 0 to just over `most`, four steps or fewer. `whole`: for what can't be halved. */
export function marks(most: number, whole: boolean): number[] {
  if (!(most > 0)) return [0, 1];
  const raw = most / 4;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const nice = ([1, 2, 5].find((m) => m * ten >= raw) ?? 10) * ten;
  const step = whole ? Math.max(1, nice) : nice;
  return Array.from({ length: Math.ceil(most / step - 1e-9) + 1 }, (_, i) => i * step);
}

/** Which of `n` bars get a name under them: few enough to be read on a phone, counted back from the newest. */
export function named(n: number, step: 'hour' | 'day' | 'month'): number[] {
  if (step === 'hour') return [0, 6, 12, 18].filter((i) => i < n);
  const every = n <= 7 ? 1 : Math.ceil(n / 5);
  return Array.from({ length: Math.ceil(n / every) }, (_, i) => n - 1 - i * every).reverse();
}
