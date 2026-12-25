export function clock(s: number, tenths = false): string {
  const t = Math.max(0, tenths ? Math.round(s * 10) / 10 : Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const ss = tenths ? sec.toFixed(1).padStart(4, '0') : String(sec).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** "2:05" or "125.4" to seconds; null when it is neither. */
export function readClock(text: string): number | null {
  const parts = text
    .trim()
    .replace(',', '.')
    .split(':')
    .map((p) => (/^\d+(\.\d+)?$/.test(p) ? Number(p) : NaN));
  return parts.length === 0 || parts.length > 3 || parts.some(Number.isNaN)
    ? null
    : parts.reduce((a, p) => a * 60 + p, 0);
}
export const size = (b: number): string =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
export const day = (ms: number): string =>
  new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
export const minutes = (s: number): string =>
  s < 90
    ? `${Math.round(s)} s`
    : s < 5400
      ? `${Math.round(s / 60)} min`
      : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
export const dollars = (n: number): string => `$${n.toFixed(2)}`;
export const feet = (n: number): string => `${Math.round(n).toLocaleString('en-US')} ft`;
